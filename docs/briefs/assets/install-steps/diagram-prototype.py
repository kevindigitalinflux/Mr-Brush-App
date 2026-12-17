import html
L={
'en':dict(share='Share',menu_more='More',add='Add to Home Screen',edit='Edit Actions',openweb='Open as Web App',addbtn='Add',name='Mr Brush',bookmark='Add Bookmark',find='Find on Page',copy='Copy',reader='Show Reader',scroll='Scroll down',url='app.mrbrushandco.co.uk',home='Home Screen',cancel='Cancel'),
'es':dict(share='Compartir',menu_more='Más',add='Añadir a pantalla de inicio',edit='Editar acciones',openweb='Abrir como app web',addbtn='Añadir',name='Mr Brush',bookmark='Añadir marcador',find='Buscar en la página',copy='Copiar',reader='Mostrar Lector',scroll='Baja',url='app.mrbrushandco.co.uk',home='Inicio',cancel='Cancelar'),
'pt':dict(share='Partilhar',menu_more='Mais',add='Adicionar ao ecrã principal',edit='Editar ações',openweb='Abrir como aplicação web',addbtn='Adicionar',name='Mr Brush',bookmark='Adicionar marcador',find='Procurar na página',copy='Copiar',reader='Mostrar Leitor',scroll='Desça',url='app.mrbrushandco.co.uk',home='Ecrã principal',cancel='Cancelar'),
}
G='#2F4A3D';B='#B8A77A';INK='#1A1C19';GR='#D0CFCA';IV='#F4F4EE'
def esc(s):return html.escape(s)
def frame(inner,w=260,h=520):
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img">
<rect x="6" y="6" width="{w-12}" height="{h-12}" rx="34" fill="{INK}"/>
<rect x="14" y="14" width="{w-28}" height="{h-28}" rx="27" fill="#fff"/>
<rect x="{w/2-34}" y="20" width="68" height="18" rx="9" fill="{INK}"/>
{inner}</svg>'''
def ring(cx,cy,r):
    return f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{B}" fill-opacity=".28" stroke="{G}" stroke-width="4"/>'
def rrect(x,y,w,h,rx,fill,stroke=None):
    s=f' stroke="{stroke}" stroke-width="1.5"' if stroke else ''
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}"{s}/>'
def text(x,y,s,size=14,weight=600,fill=INK,anchor='start'):
    return f'<text x="{x}" y="{y}" font-family="Lato, Arial, sans-serif" font-size="{size}" font-weight="{weight}" fill="{fill}" text-anchor="{anchor}">{esc(s)}</text>'
def arrow(x1,y1,x2,y2):
    return f'<path d="M{x1} {y1} L{x2} {y2}" stroke="{G}" stroke-width="4" stroke-linecap="round"/><path d="M{x2} {y2} l-9 2 m9 -2 l-3 9" stroke="{G}" stroke-width="4" stroke-linecap="round" fill="none"/>'
def page(lang):
    t=L[lang]
    return (rrect(26,56,208,70,12,IV)+rrect(38,70,40,40,10,B)+text(46,96,'MB',14,800,'#fff')+text(88,86,'Mr Brush',15,800)+text(88,104,'& Co',12,500,'#737874')
      +rrect(26,138,208,12,6,GR)+rrect(26,160,150,12,6,GR)+rrect(26,182,180,12,6,GR))
def bar(lang,mode):
    t=L[lang]
    s=rrect(24,456,212,44,22,'#EDEDEA')+text(100,483,t['url'][:18]+'…',11,500,'#434844','middle')
    if mode=='dots':
        s+=f'<circle cx="212" cy="478" r="3" fill="{INK}"/>'.replace('cx="212"','cx="203"')+f'<circle cx="212" cy="478" r="3" fill="{INK}"/><circle cx="221" cy="478" r="3" fill="{INK}"/>'
    else:
        s+=f'<g transform="translate(200,466)" stroke="{INK}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M12 14V2m-5 5 5-5 5 5M6 11H3v13h18V11h-3"/></g>'
    return s
def step1(lang):  # three dots
    return frame(page(lang)+bar(lang,'dots')+ring(212,478,26)+arrow(150,420,196,458))
def step1b(lang):
    return frame(page(lang)+bar(lang,'share')+ring(212,478,26)+arrow(150,420,196,458))
def menu_row(y,label,icon,hl=False,dim=False):
    fill='#fff'; col=INK if not dim else '#9a9a95'
    s=rrect(34,y,192,44,10,'#F7F7F3' if not hl else '#fff')
    s+=rrect(44,y+11,22,22,6,GR if not hl else G)
    s+=text(76,y+29,label,14,700 if hl else 500,col)
    return s
def step2(lang):
    t=L[lang]
    s=page(lang)+f'<rect x="14" y="14" width="232" height="492" rx="27" fill="#000" fill-opacity=".25"/>'
    s+=rrect(24,236,212,224,18,'#fff','#c8c8c3')
    s+=menu_row(244,t['reader'],'',dim=True)+menu_row(292,t['find'],'',dim=True)
    s+=menu_row(340,t['share'],'',hl=True)+menu_row(388,t['bookmark'],'',dim=True)
    s+=ring(130,362,0)+f'<rect x="30" y="338" width="200" height="48" rx="12" fill="{B}" fill-opacity=".28" stroke="{G}" stroke-width="4"/>'
    s+=bar(lang,'dots')
    return frame(s)
def step3(lang):
    t=L[lang]
    s='<rect x="14" y="14" width="232" height="492" rx="27" fill="#E9E9E4"/>'
    s+=rrect(22,50,216,440,20,'#fff')
    s+=rrect(36,66,188,36,12,IV)+text(46,89,t['name'],13,800)
    for i,x in enumerate((44,92,140,188)):
        s+=f'<circle cx="{x}" cy="132" r="16" fill="{GR}"/>'
    s+=menu_row(168,t['copy'],'',dim=True)+menu_row(216,t['bookmark'],'',dim=True)
    s+=f'<rect x="30" y="268" width="200" height="56" rx="12" fill="{B}" fill-opacity=".28" stroke="{G}" stroke-width="4"/>'
    s+=rrect(44,281,30,30,7,G)+text(59,303,'+',22,800,'#fff','middle')
    # long label wraps
    words=t['add']
    if len(words)>16:
        parts=words.split(' ');mid=len(parts)//2
        l1=' '.join(parts[:mid]);l2=' '.join(parts[mid:])
        s+=text(84,292,l1,13,800)+text(84,309,l2,13,800)
    else:
        s+=text(84,301,words,14,800)
    s+=menu_row(336,t['edit'],'',dim=True)
    s+=f'<g opacity=".9">{text(130,452,"↓ "+t["scroll"],13,700,G,"middle")}</g>'
    return frame(s)
def step4(lang):
    t=L[lang]
    s='<rect x="14" y="14" width="232" height="492" rx="27" fill="#E9E9E4"/>'
    s+=rrect(22,50,216,430,20,'#fff')
    s+=text(38,82,t['cancel'],12,500,'#737874')
    s+=f'<rect x="150" y="62" width="76" height="30" rx="15" fill="{B}" fill-opacity=".28" stroke="{G}" stroke-width="4"/>'
    s+=text(188,83,t['addbtn'][:11],12,800,INK,'middle')
    s+=rrect(36,118,188,64,12,IV)+rrect(46,130,40,40,10,B)+text(54,156,'MB',14,800,'#fff')+text(98,156,t['name'],15,800)
    s+=f'<rect x="30" y="206" width="200" height="56" rx="12" fill="{B}" fill-opacity=".28" stroke="{G}" stroke-width="4"/>'
    wl=t['openweb']
    if len(wl)>18:
        p=wl.split(' ');m=len(p)//2;s+=text(42,230,' '.join(p[:m]),12.5,700)+text(42,247,' '.join(p[m:]),12.5,700)
    else:
        s+=text(42,239,wl,13.5,700)
    s+=rrect(176,222,44,26,13,G)+f'<circle cx="207" cy="235" r="10" fill="#fff"/>'
    return frame(s)
def step5(lang):
    t=L[lang]
    s='<rect x="14" y="14" width="232" height="492" rx="27" fill="#3b4a55"/><rect x="14" y="14" width="232" height="492" rx="27" fill="url(#g)" opacity="0"/>'
    xs=(34,100,166)
    ys=(70,150,230,310)
    for yi,y in enumerate(ys):
        for xi,x in enumerate(xs):
            if (yi,xi)==(1,1):continue
            s+=f'<rect x="{x}" y="{y}" width="56" height="56" rx="13" fill="#fff" fill-opacity=".25"/>'
    s+=f'<rect x="92" y="142" width="72" height="72" rx="17" fill="{B}" fill-opacity=".45" stroke="#fff" stroke-width="5"/><rect x="88" y="138" width="80" height="80" rx="19" fill="none" stroke="{G}" stroke-width="4"/>'
    s+=f'<rect x="100" y="150" width="56" height="56" rx="13" fill="{B}"/>'+text(128,186,'MB',18,800,'#fff','middle')
    s+=text(128,232,t['name'],13,800,'#fff','middle')
    s+=rrect(34,432,192,60,26,'#fff')+''.join(f'<rect x="{x}" y="444" width="36" height="36" rx="9" fill="#3b4a55" fill-opacity=".5"/>' for x in (46,92,138,184-4))
    return frame(s)

A={
'en':dict(btn='Install on Android',title='Install app',cancel='Cancel',install='Install',row='Install app and create shortcut',alt='or Install app',more='More'),
'es':dict(btn='Instalar en Android',title='Instalar app',cancel='Cancelar',install='Instalar',row='Instalar y crear acceso directo',alt='o Instalar app',more='Más'),
'pt':dict(btn='Instalar no Android',title='Instalar app',cancel='Cancelar',install='Instalar',row='Instalar e criar atalho',alt='ou Instalar app',more='Mais'),
}
def wrap(s,n):
    p=s.split(' ');lines=[];cur=''
    for w in p:
        if len((cur+' '+w).strip())>n and cur: lines.append(cur);cur=w
        else: cur=(cur+' '+w).strip()
    lines.append(cur);return lines
def multi(x,y,s,n,size=13,weight=700,lh=17,fill=INK,anchor='start'):
    return ''.join(text(x,y+i*lh,l,size,weight,fill,anchor) for i,l in enumerate(wrap(s,n)))
def chrome_top(lang):
    t=L[lang]
    return rrect(24,46,212,38,19,'#EDEDEA')+text(130,70,t['url'],11,500,'#434844','middle')
def chrome_nav(dots_ring=False):
    s=rrect(24,456,212,44,22,'#EDEDEA')
    # home
    s+=f'<path d="M52 486v-10l8-7 8 7v10z" fill="none" stroke="{INK}" stroke-width="2.2" stroke-linejoin="round"/>'
    # plus
    s+=f'<path d="M104 468v16M96 476h16" stroke="{INK}" stroke-width="2.6" stroke-linecap="round"/>'
    # tabs
    s+=f'<rect x="143" y="467" width="18" height="18" rx="4" fill="none" stroke="{INK}" stroke-width="2.2"/>'
    # dots vertical
    s+=''.join(f'<circle cx="204" cy="{y}" r="2.8" fill="{INK}"/>' for y in (468,478,488))
    return s
def a_page_btn(lang):
    t=A[lang]
    s='<g transform="translate(0,44)">'+page(lang)+'</g>'
    s+=f'<rect x="26" y="248" width="208" height="56" rx="14" fill="{G}"/>'
    s+=text(130,282,t['btn'],15,800,'#fff','middle')
    return s
def a_step1(lang):
    s=chrome_top(lang)+a_page_btn(lang)+chrome_nav()+f'<rect x="20" y="242" width="216" height="68" rx="18" fill="{B}" fill-opacity=".28" stroke="{G}" stroke-width="4"/>'
    s+=f'<path d="M190 376V330" stroke="{G}" stroke-width="5" stroke-linecap="round"/><path d="M176 342l14-14 14 14" stroke="{G}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'
    return frame(s)
def dialog(lang,ring_install=True):
    t=A[lang]
    s=f'<rect x="14" y="14" width="232" height="492" rx="27" fill="#000" fill-opacity=".45"/>'
    s+=rrect(22,176,216,186,24,'#fff')
    s+=text(40,214,t['title'],16,800)
    s+=rrect(40,230,44,44,11,B)+text(62,259,'MB',14,800,'#fff','middle')
    s+=text(94,248,'Mr Brush & Co',14,800)+text(94,266,'app.mrbrushandco.co.uk',9.5,500,'#434844')
    s+=text(66,336,t['cancel'],14,700,G,'middle')
    s+=rrect(130,312,98,40,20,G)+text(179,338,t['install'],14,800,'#fff','middle')
    if ring_install:
        s+=f'<rect x="124" y="306" width="110" height="52" rx="26" fill="{B}" fill-opacity=".3" stroke="{G}" stroke-width="4"/>'
    return s
def a_step2(lang):
    s=chrome_top(lang)+a_page_btn(lang)+chrome_nav()+dialog(lang)
    return frame(s)
def f_step1(lang):
    s=chrome_top(lang)+'<g transform="translate(0,44)">'+page(lang)+'</g>'
    s+=chrome_nav()+ring(204,478,28)+arrow(150,420,184,456)
    return frame(s)
def f_step2(lang):
    t=A[lang]
    s=chrome_top(lang)+'<g transform="translate(0,44)">'+page(lang)+'</g>'+f'<rect x="14" y="14" width="232" height="492" rx="27" fill="#000" fill-opacity=".25"/>'
    s+=rrect(34,262,204,190,18,'#fff','#c8c8c3')
    for i,(y,w) in enumerate(((272,150),(314,120))):
        s+=rrect(46,y+10,22,22,6,GR)+rrect(80,y+16,w,10,5,GR)
    s+=f'<rect x="40" y="356" width="192" height="64" rx="12" fill="{B}" fill-opacity=".28" stroke="{G}" stroke-width="4"/>'
    s+=rrect(50,376,24,24,6,G)
    s+=multi(84,382,t['row'],20,12.5,800,16)
    s+=text(84,414,t['alt'],11,500,'#434844')
    s+=rrect(46,430,22,12,6,GR)+rrect(80,432,100,8,4,GR)
    return frame(s)
def a_home(lang):
    return step5(lang)
out2='<!doctype html><meta charset="utf-8"><style>body{background:#F4F4EE;font-family:Lato,Arial;margin:16px}h2{margin:18px 0 2px}h3{margin:2px 0 6px;font-size:14px;color:#434844}.row{display:flex;gap:14px;flex-wrap:wrap}svg{width:240px;height:auto}</style>'
cap={'iphone':'iPhone: (1a) three dots OR (1b) Share button, (2) Share, (3) Add to Home Screen, (4) toggle and Add, (5) icon','main':'Android main route: (1) tap the Install on Android button, (2) tap Install in the pop-up, (3) icon','fb':'Android fallback: (1) three dots in the bottom bar, (2) menu row, (3) same pop-up as main route, (4) icon'}
for lang in ('en','es','pt'):
    out2+=f'<h2>{lang}</h2>'
    out2+=f'<h3>{cap["iphone"]}</h3><div class="row">'+''.join(f(lang) for f in (step1,step1b,step2,step3,step4,step5))+'</div>'
    out2+=f'<h3>{cap["main"]}</h3><div class="row">'+''.join(f(lang) for f in (a_step1,a_step2,a_home))+'</div>'
    out2+=f'<h3>{cap["fb"]}</h3><div class="row">'+''.join(f(lang) for f in (f_step1,f_step2,a_step2,a_home))+'</div>'
open('prototype-sheet.html','w',encoding='utf-8').write(out2)

out='<!doctype html><meta charset="utf-8"><style>body{background:#F4F4EE;font-family:Lato,Arial;margin:16px}h2{margin:18px 0 6px}.row{display:flex;gap:14px;flex-wrap:wrap}svg{width:240px;height:auto}</style>'
for lang in ('en','es','pt'):
    out+=f'<h2>{lang}</h2><div class="row">'+''.join(f(lang) for f in (step1,step1b,step2,step3,step4,step5))+'</div>'
open('sheet.html','w',encoding='utf-8').write(out)
