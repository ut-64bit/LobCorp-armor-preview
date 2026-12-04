# 配布版 index.html を作る: template.html に gameloader.js を埋め込むだけ（ゲーム素材は含めない）
import os
here=os.path.dirname(os.path.abspath(__file__))
t=open(os.path.join(here,'template.html'),encoding='utf-8').read()
js=open(os.path.join(here,'gameloader.js'),encoding='utf-8').read()
assert t.count('<script>/*LOADER*/</script>')==1
out=t.replace('<script>/*LOADER*/</script>','<script>\n'+js+'</script>')
p=os.path.join(here,'..','index.html')
open(p,'w',encoding='utf-8').write(out)
print(p,len(out))
