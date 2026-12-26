"""Standard tuning, high string first. Minimum-motion monophonic fingering."""
import json

def tablature(notes,stem,dest,custom=None):
    strings=[64,59,55,50,45,40] if stem=='guitar' else [43,38,33,28]
    strings=custom or strings
    names='eBGDAE' if stem=='guitar' else 'GDAE'
    states={None:0}
    parents=[]
    for start,dur,n in notes:
        options=[(i,n-base) for i,base in enumerate(strings) if 0<=n-base<=24]
        if not options: raise ValueError('Outside fretboard')
        paths={}
        for i,f in options:
            penalty=.09*f+.38*max(0,f-12)
            def cost(last):
                if last is None: return penalty
                j,g=last
                return states[last]+penalty+abs(i-j)*1.1+(.45*abs(f-g) if f*g else .9)
            prev=min(states,key=cost)
            paths[i,f]=(cost(prev),prev)
        parents.append(paths)
        states={k:v[0] for k,v in paths.items()}
    cur=min(states,key=states.get)
    result=[]
    for row,table in zip(reversed(notes),reversed(parents)):
        result.append([*row,*cur])
        cur=table[cur][1]
    result.reverse()
    result=refinger(result,strings)
    (dest/(stem+'.tab.json')).write_text(json.dumps(result))
    lowest='C C# D D# E F F# G G# A A# B'.split()[strings[-1]%12]
    names=[*(names if len(strings)>len(names) else names[:-1]),lowest]
    lines=[stem+' | lowest '+lowest+' | seconds | single-note estimate']
    for k in range(0,len(result),10):
        group=result[k:k+10]
        lines+=['','   '+''.join(f'{t:<8.2f}' for t,*_ in group)]
        for i,name in enumerate(names):
            lines.append(name+'|-' + ''.join((str(f) if j==i else '').ljust(8,'-') for _,_,_,j,f in group)+'|')
    (dest/(stem+'.txt')).write_text('\n'.join(lines))


def refinger(rows,strings):
    """Phrase-level beam search. Preserve every detected pitch and onset.
    Carry the last fretted position across open strings, and prefer retaining ringing notes.
    """
    from statistics import median
    from itertools import groupby
    from heapq import nsmallest
    if not rows:return []
    # cost, finger position, last fretted time, sounding frets, linked backpointer
    paths=[(0.,3.,-5.,{},None)]
    for t,group in groupby(rows,key=lambda r:r[0]):
        notes=list(group)
        # Enumerate feasible simultaneous positions; retain the incoming layout as fallback.
        choices=[]
        def place(k,used,positions,lo,hi):
            if k==len(notes):
                frets=[f for i,f in positions if f]
                center=median(frets) if frets else 0.
                spread=(hi-lo) if frets else 0
                effort=.12*center+.32*max(0,center-10)+.42*spread+1.8*max(0,spread-3)**2
                choices.append((effort,center,positions))
                return
            for i,base in enumerate(strings):
                f=notes[k][2]-base
                if not 0<=f<=24 or used&(1<<i):continue
                l,h=(min(lo,f),max(hi,f)) if f else (lo,hi)
                if h-l<=5:place(k+1,used|(1<<i),positions+[(i,f)],l,h)
        place(0,0,[],25,0)
        if not choices:
            # A single over-stretched detection must not disable the whole phrase.
            # Retain its existing valid assignments. The editor flags large jumps.
            incoming=[(r[3],r[4]) for r in notes]
            if len({i for i,_ in incoming})!=len(incoming) or any(
                    not 0<=i<len(strings) or not 0<=f<=24 or strings[i]+f!=r[2]
                    for r,(i,f) in zip(notes,incoming)):
                raise ValueError('Invalid incoming string assignment')
            choices=[(0.,0.,incoming)]
        pool={}
        for cost,anchor,last,held,link in paths:
            ringing={i:v for i,v in held.items() if v[0]>t+.001}
            for effort,center,pos in choices:
                move=abs(center-anchor) if center else 0.
                gap=t-last
                fade=max(0.,1-gap/1.2)
                charge=effort+fade*(1.05*move+1.15*max(0,move-2-6*gap)**2+80*(gap<=.301 and move>=7))
                active=ringing.copy()
                for (i,f),r in zip(pos,notes):
                    if i in active:charge+=min(5.,14*(active[i][0]-t))
                    active[i]=(t+r[1],f)
                frets=[f for end,f in active.values() if f]
                if frets:charge+=1.9*max(0,max(frets)-min(frets)-4)
                new=cost+charge
                # Two identical shapes may leave different notes ringing; keep both
                # histories until the next attack proves which one can sustain.
                identity=(tuple(pos),center or anchor,tuple(sorted(ringing.items())))
                if identity not in pool or new<pool[identity][0]:
                    pool[identity]=(new,center or anchor,t if center else last,active,(link,pos))
        paths=nsmallest(48,pool.values(),key=lambda x:x[0])
    link=paths[0][-1];blocks=[]
    while link is not None:
        link,pos=link;blocks.append(pos)
    placements=(v for block in reversed(blocks) for v in block)
    result=[];held={}
    for r,(i,f) in zip(rows,placements):
        if i in held:
            prev=held[i]
            prev[1]=min(prev[1],round(r[0]-prev[0],4))
        row=[*r[:3],i,f]
        held[i]=row;result.append(row)
    return result
