import io
import json
import pathlib
import re
import sys
import zipfile

def line(text):
    return re.sub(r"\s+", " ", text).strip()[:700]

root = pathlib.Path(sys.argv[1])
contexts = list(root.rglob('error-context.md'))
archives = list(root.rglob('trace.zip'))
assert contexts and archives, 'No Playwright failure context and trace found'
for file in contexts:
    print("FAILURE CONTEXT",file.parent.name)
    lines = file.read_text().splitlines()
    for s in lines:
        if re.search(r"Unavailable now|official rest[- ]area location|Round Rock|Greenfield|Anaconda|Test rest area|popup|dialog|coordinates|latitude|longitude|Check this location|Land management|Rest Area Westbound|Map center|Gree[nf]|Central Texas|bound rest area|rest-area marker",s,re.I):
            print("  ",line(s))
for file in archives:
    print("TRACE",file.parent.name)
    with zipfile.ZipFile(file) as archive:
        for member in archive.namelist():
            if not member.endswith('.trace'):
                continue
            events = [json.loads(l) for l in archive.read(member).splitlines() if l]
            before = {e.get('callId'):e for e in events if e.get('type')=='before'}
            for e in events:
                if e.get('type')=='after' and e.get('error'):
                    action=before.get(e.get('callId'),{})
                    print("  failed call",action.get('apiName'),line(str(action.get('params',{}))),line(str(e['error'].get('message',''))))
            for e in list(before.values())[-22:]:
                p=e.get('params',{})
                detail=p.get('selector') or p.get('expression') or p.get('assertion') or ''
                if 'expect' in str(e.get('method','')).lower():
                    detail+=' '+str(p.get('expectedText',''))[:210]
                print('  action',e.get('callId'),e.get('apiName',e.get('method')),line(detail)[:260])
            snapshots=[e for e in events if e.get('type')=='frame-snapshot' and e.get('snapshot',{}).get('isMainFrame')]
            for e in snapshots[-12:]:
                snapshot=e['snapshot']
                marker_titles=[]
                popups=[]
                status=[]
                def inspect(node):
                    if isinstance(node,str):
                        if 'Unavailable now' in node or 'official rest-area location' in node: status.append(line(node)[:190])
                        return
                    if not isinstance(node,list): return
                    if len(node)>1 and isinstance(node[1],dict):
                        attrs=node[1]
                        if 'leaflet-popup' in attrs.get('class','') or 'spot-info' in attrs.get('class',''): popups.append(attrs.get('class',''))
                        if 'kt-rest-icon' in attrs.get('class',''): marker_titles.append(attrs.get('title',''))
                    for child in node[1:]: inspect(child)
                inspect(snapshot.get('html'))
                if marker_titles or status or popups: print('  snapshot delta',snapshot.get('snapshotName'),marker_titles[:8],status[:4],popups[:7])
