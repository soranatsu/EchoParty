"""Offline tests for processor selection and mid-track retry. No model downloads."""
import contextlib
import io
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import numpy as np
import soundfile as sf

sys.path.insert(0,str(Path(__file__).resolve().parent/'desktop'))
import instrument_lab as lab

def device(enabled,busy):
    with patch.object(lab,'cuda_busy',return_value=busy):
        return lab.select_device(SimpleNamespace(is_available=lambda:enabled))

assert [lab.worker_threads(n) for n in [None,1,2,6,12,32,96]]==[2,1,1,3,6,8,8]
assert device(False,False)==('cpu','default')
assert device(True,False)==('cuda','default')
assert device(True,True)==('cpu','busy')

class Model:
    sources=['test']
    def eval(self):return self
    def to(self,device):
        if self.fail_load:raise RuntimeError('simulated device failure')
        return self

def simulate(case):
    # Three windows with a short tail. Verify sample-for-sample equality across
    # the overlap, including the portion where the original device failed.
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)
        values=np.arange(11*lab.SR+51,dtype=np.int32)%257
        signal=np.column_stack((values,-values)).astype('float32')/512
        sf.write(folder/'in.wav',signal,lab.SR,subtype='FLOAT')
        calls=[]
        fake=SimpleNamespace(cuda=SimpleNamespace(is_available=lambda:True),
            set_num_threads=lambda n:None,inference_mode=contextlib.nullcontext)
        def create():
            model=Model()
            model.fail_load=case=='load'
            return model
        bundle=SimpleNamespace(sample_rate=lab.SR,get_model=create)
        audio=SimpleNamespace(pipelines=SimpleNamespace(HDEMUCS_HIGH_MUSDB_PLUS=bundle))
        def infer(torch,model,x,device,seconds):
            calls.append(device)
            if case=='oom' and len(calls)==2:raise RuntimeError('simulated allocation failure')
            return x.T.copy()[None]
        clock=[0.,12.,12.,13.,13.,14.] if case=='slow' else [0.,1.,1.,2.,2.,3.]
        log=io.StringIO()
        with patch.dict(sys.modules,torch=fake,torchaudio=audio), \
             patch.object(lab,'infer_segment',side_effect=infer), \
             patch.object(lab,'cuda_busy',return_value=False), \
             patch('time.monotonic',side_effect=clock),contextlib.redirect_stdout(log):
            lab.split(folder/'in.wav',folder)
        expected={'oom':['cuda','cuda','cpu','cpu'],'load':['cpu']*3,
                  'slow':['cuda','cpu','cpu'],'ok':['cuda']*3}
        assert calls==expected[case],calls
        actual,rate=sf.read(folder/'test.wav',dtype='float32')
        assert rate==lab.SR and actual.shape==signal.shape
        np.testing.assert_allclose(actual,signal,rtol=0,atol=6e-8)
        if case!='ok':assert 'DEVICE cpu' in log.getvalue()

for scenario in ('ok','load','oom','slow'):simulate(scenario)
print('Device selection and simulated GPU load, inference and stall recovery passed. No sample gaps.')
