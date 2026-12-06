#!/usr/bin/env python3
"""Genera il sito statico LashLab in ./public (pagine, immagini WebP, sitemap, robots).
Uso: python3 build.py   — nessuna dipendenza oltre a Pillow."""
import json, shutil, html
from urllib.parse import quote
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).parent
OUT = ROOT / 'public'
BASE = 'https://lashlabstudio.it'             # dominio definitivo (Aruba), collegato a Vercel il 6 dicembre 2026
INDEXABLE = True                            # visibile ai motori di ricerca dal 6 dicembre 2026 (via libera di Daniele)
V = '11'                                    # versione di css/js per la cache

NAME, STREET, CAP, CITY, PROV = 'LashLab', 'Via Bruno Corti 13', '25089', 'Villanuova sul Clisi', 'BS'
TEL_SHOW, TEL, WA = '351 758 1911', '+393517581911', '393517581911'
IG = 'https://www.instagram.com/lashlab_studio_villanuovabs/'
# Soggetti: LashLab è un'insegna. Il centro estetico è di Erodita Kola; Jona Mujali opera in autonomia nello studio. Ognuna ha la propria partita IVA.
OWNER, OWNER_VAT = 'Erodita Kola', '04524640986'
OP2, OP2_VAT = 'Jona Mujali', '04519430989'
EMAIL = 'info@lashlabstudio.it'   # casella da creare su Aruba
EMAIL_ON = False                  # mettere True quando la casella esiste: fino ad allora nell'informativa compare solo il telefono
CONTACT = (f'<a href="mailto:{EMAIL}">{EMAIL}</a> oppure telefono ' if EMAIL_ON else 'telefono o WhatsApp ')
AGENCY = 'https://drome-site.vercel.app/'   # agenzia che ha realizzato il sito; da aggiornare quando DROME avrà il suo dominio
MAPS = 'https://maps.app.goo.gl/PpTxQgeD3phNrBEP8'
WA_GENERIC = f'https://wa.me/{WA}?text=Ciao%20LashLab!%20Vorrei%20prenotare%20un%20appuntamento.'

# ---------- immagini ----------
IMGS = {  # nome: (sorgente, larghezze)
 'logo': ('logo.jpg', [96, 240, 500]),
 **{f'w-{k}': (f'w-{k}.jpg', [480, 800]) for k in ['eye', 'lam', 'brow', 'dots', 'pen', 'nail', 'hand']},
 **{f's-{i}': (f's-{i}.jpg', [560, 1120]) for i in range(1, 5)},
 **{f'i-{k}': (f'i-{k}.jpg', [480, 800, 1200]) for k in ['nails', 'lam', 'ext', 'brow', 'face']},
}
SIZES = {}
def make_images():
    d = OUT / 'img'; d.mkdir(parents=True, exist_ok=True)
    for name, (src, widths) in IMGS.items():
        im = Image.open(ROOT / 'sorgenti' / src).convert('RGB')
        SIZES[name] = im.size
        for w in widths:
            w2 = min(w, im.width)
            im.resize((w2, round(im.height * w2 / im.width)), Image.LANCZOS).save(d / f'{name}-{w}.webp', 'WEBP', quality=78, method=6)
    Image.open(ROOT / 'sorgenti/logo.jpg').convert('RGB').resize((180, 180), Image.LANCZOS).save(OUT / 'apple-touch-icon.png')
    Image.open(ROOT / 'sorgenti/logo.jpg').convert('RGB').resize((48, 48), Image.LANCZOS).save(OUT / 'favicon.png')

def img(name, alt, sizes, lazy=True, cls=''):
    _, widths = IMGS[name]; w, h = SIZES[name]
    srcset = ', '.join(f'/img/{name}-{x}.webp {x}w' for x in widths)
    extra = 'loading="lazy" decoding="async"' if lazy else 'fetchpriority="high" decoding="async"'
    c = f' class="{cls}"' if cls else ''
    return f'<img{c} src="/img/{name}-{widths[-1]}.webp" srcset="{srcset}" sizes="{sizes}" width="{w}" height="{h}" alt="{html.escape(alt)}" {extra}>'

# ---------- contenuti ----------
SERVICES = [
 dict(slug='extension-ciglia', name='Extension ciglia', tag='Ciglia', img='i-ext', alt='Primo piano di uno sguardo con ciglia lunghe e definite', extra_img=('w-eye', 'Extension ciglia effetto volume'),
  short='Dal one to one più naturale al volume: l’effetto si sceglie sulla forma del tuo occhio.',
  title='Extension Ciglia a Villanuova sul Clisi e Gavardo | LashLab',
  desc='Extension ciglia da LashLab a Villanuova sul Clisi, vicino a Gavardo: one to one, volume, effetto wet e foxy. Consulenza, applicazione e refill.',
  lead='Uno sguardo definito ogni mattina, senza mascara. Ogni applicazione parte dalla forma del tuo occhio e dallo stato delle tue ciglia naturali.',
  body='''<h2>Gli effetti che realizziamo</h2>
<ul><li><strong>One to one</strong>: un’extension per ogni ciglio naturale, per un risultato molto naturale che valorizza lo sguardo.</li>
<li><strong>Volume</strong>: più extension leggere per ciglio, per uno sguardo più pieno e incorniciato. Anche in versione soft, adatta a ogni occasione.</li>
<li><strong>Effetto wet</strong>: ciglia definite e lucide, un’alternativa naturale al one to one.</li>
<li><strong>Effetto foxy</strong>: lunghezze che crescono verso l’esterno per allungare l’occhio.</li></ul>
<p>Su richiesta si possono aggiungere <strong>ciglia colorate, glitter o un brillante</strong>.</p>
<p>La <strong>curvatura</strong> viene scelta in base all’occhio: ogni occhio ha il suo effetto.</p>
<h2>Come si svolge l’appuntamento</h2>
<p>Si comincia con una breve consulenza su forma dell’occhio, ciglia naturali e risultato desiderato. L’applicazione si svolge da sdraiata e a occhi chiusi. Al termine ricevi le indicazioni per la cura a casa e per il refill.</p>''',
  care=['Evita acqua, vapore e sauna nelle prime 24 ore.', 'Pettina le ciglia ogni mattina con lo scovolino pulito.', 'Usa struccanti senza oli e non strofinare gli occhi.', 'Niente mascara waterproof né piegaciglia sulle extension.', 'Prenota il refill prima che le ciglia si diradino troppo.'],
  faq=[('Le extension rovinano le ciglia naturali?', 'No, se vengono applicate da professioniste preparate e con prodotti di qualità: ogni extension è scelta in base al ciglio naturale che la sostiene.'),
       ('Ogni quanto si fa il refill?', 'Le extension seguono il ricambio naturale delle ciglia. Il momento giusto per il refill dipende dalle tue ciglia e dall’effetto scelto: te lo indichiamo dopo la prima applicazione.'),
       ('Devo arrivare struccata?', 'Sì: meglio senza mascara né trucco occhi, e senza lenti a contatto.')]),
 dict(slug='laminazione', name='Laminazione', h1='Laminazione ciglia e sopracciglia', tag='Ciglia e sopracciglia', img='i-lam', alt='Primo piano di ciglia naturali incurvate e sopracciglia pettinate verso l’alto', extra_img=('w-lam', 'Laminazione sopracciglia'),
  short='Ciglia e sopracciglia naturali più ordinate, piene e definite, senza aggiungere nulla.',
  title='Laminazione Ciglia e Sopracciglia a Villanuova sul Clisi | LashLab',
  desc='Laminazione ciglia e sopracciglia da LashLab, a Villanuova sul Clisi vicino a Gavardo: valorizza i tuoi peli naturali, senza extension.',
  lead='La laminazione lavora sui tuoi peli naturali: li ordina, li incurva e li rende più visibili, senza applicare extension.',
  body='''<h2>Laminazione ciglia</h2>
<p>Dona curvatura alle ciglia naturali, dalla radice alla punta. È adatta a chi desidera uno sguardo più aperto mantenendo le proprie ciglia.</p>
<h2>Laminazione sopracciglia</h2>
<p>Disciplina i peli delle sopracciglia e li fissa nella direzione scelta, per un arco pieno e ordinato. Si può eseguire nella stessa seduta delle extension ciglia.</p>
<h2>Laminazione o extension?</h2>
<p>La laminazione valorizza ciò che hai già; le extension aggiungono lunghezza e volume. In consulenza valutiamo insieme la scelta più adatta alle tue ciglia e alle tue abitudini.</p>''',
  faq=[('La laminazione sostituisce le extension?', 'Sono due trattamenti diversi: la laminazione non aggiunge ciglia, ne migliora forma e ordine. Molte clienti la scelgono proprio per l’effetto naturale.'),
       ('Posso abbinare sopracciglia e ciglia?', 'Sì, nella stessa seduta si possono eseguire due trattamenti, ad esempio laminazione sopracciglia ed extension ciglia.')]),
 dict(slug='henne-sopracciglia', name='Henné sopracciglia', tag='Sopracciglia', img='i-brow', alt='Primo piano di sopracciglia piene e definite', extra_img=('w-brow', 'Sopracciglia definite ed extension ciglia'),
  short='Forma e colore studiati sul viso, per sopracciglia definite che incorniciano lo sguardo.',
  title='Henné Sopracciglia a Villanuova sul Clisi | LashLab',
  desc='Henné sopracciglia da LashLab a Villanuova sul Clisi: progettazione della forma e scelta del colore per sopracciglia definite e naturali.',
  lead='Definire le sopracciglia è uno dei modi più efficaci per valorizzare lo sguardo e riequilibrare il viso.',
  body='''<h2>Forma e colore</h2>
<p>Il risultato dipende da due scelte: la <strong>progettazione della forma</strong>, costruita sulle proporzioni del viso, e la <strong>scelta del colore</strong>, in armonia con capelli e carnagione. Per questo ogni trattamento inizia con una consulenza accurata.</p>
<h2>Per chi è indicato</h2>
<p>Per chi ha sopracciglia chiare, rade o poco definite e desidera un effetto più pieno senza ricorrere al trucco quotidiano.</p>''',
  faq=[('Che differenza c’è con il trucco permanente?', 'L’henné colora pelle e peli in superficie ed è temporaneo. Il trucco permanente è una dermopigmentazione, con un risultato che dura molto più a lungo.')]),
 dict(slug='trattamenti-viso', name='Microneedling', tag='Viso', img='i-face', alt='Trattamento viso in cabina, con applicazione di un prodotto a pennello', extra_img=('w-dots', 'Microneedling'),
  short='Biostimolazione mininvasiva della pelle, per migliorarne texture e luminosità.',
  title='Microneedling e Trattamenti Viso a Villanuova sul Clisi | LashLab',
  desc='Microneedling da LashLab a Villanuova sul Clisi, vicino a Gavardo: trattamento viso mininvasivo di biostimolazione, preceduto da consulenza.',
  lead='Il microneedling è un trattamento mininvasivo di biostimolazione meccanica, pensato per migliorare l’aspetto della pelle.',
  body='''<h2>Che cos’è</h2>
<p>Attraverso micro-stimolazioni controllate della pelle, il microneedling ne sollecita il naturale rinnovamento. Viene eseguito in studio con strumenti dedicati.</p>
<h2>Prima di prenotare</h2>
<p>Il trattamento è sempre preceduto da una consulenza, per valutare insieme se è adatto alla tua pelle e che risultato è ragionevole aspettarsi. Se hai pelle sensibile o condizioni particolari, segnalalo quando ci scrivi.</p>''',
  faq=[('Il microneedling è adatto a tutti?', 'Non sempre: per questo facciamo prima una consulenza. In presenza di problemi dermatologici è opportuno sentire anche il parere del medico.')]),
 dict(slug='trucco-permanente', name='Trucco permanente', tag='Dermopigmentazione', img='w-pen', alt='Labbra dopo la dermopigmentazione eseguita nello studio LashLab',
  short='Dermopigmentazione di labbra, eyeliner e sopracciglia, anche per ritoccare lavori esistenti.',
  title='Trucco Permanente a Villanuova sul Clisi | LashLab',
  desc='Trucco permanente da LashLab a Villanuova sul Clisi: dermopigmentazione di labbra, eyeliner e sopracciglia e ritocco di lavori esistenti.',
  lead='Labbra, eyeliner e sopracciglia definiti a lungo, con un risultato studiato sul tuo viso.',
  body='''<h2>Le zone che trattiamo</h2>
<ul><li><strong>Labbra</strong>: colore e definizione del contorno.</li>
<li><strong>Eyeliner</strong>: una linea che valorizza l’occhio ogni giorno.</li>
<li><strong>Sopracciglia</strong>: forma e pienezza costruite sulle proporzioni del viso.</li></ul>
<h2>Ritocco di lavori esistenti</h2>
<p>È possibile riprendere un trucco permanente eseguito in passato, anche altrove, per ravvivarne il colore o ridefinirne la forma. La fattibilità si valuta in consulenza.</p>''',
  faq=[('Serve una consulenza prima?', 'Sì: forma, colore e fattibilità si decidono insieme prima del trattamento.')]),
 dict(slug='unghie', name='Unghie, manicure e pedicure', tag='Mani e piedi', img='i-nails', alt='Mani curate con unghie a mandorla color nude',
  short='Nail design, manicure e pedicure: mani e piedi curati, con decorazioni scelte insieme.',
  title='Unghie, Manicure e Pedicure a Villanuova sul Clisi | LashLab',
  desc='Nail design, manicure e pedicure da LashLab a Villanuova sul Clisi, vicino a Gavardo: forme armoniose e decorazioni personalizzate.',
  lead='Forme armoniose, colori e decorazioni scelti insieme: la cura di mani e piedi completa il tuo look.',
  body='''<h2>Nail design</h2>
<p>Dalla french classica alle decorazioni disegnate a mano: forma, lunghezza e stile si scelgono in base alle tue mani e alle tue abitudini.</p>
<h2>Manicure e pedicure</h2>
<p>Trattamenti di cura per unghie e pelle di mani e piedi, da soli o prima dell’applicazione del colore.</p>''',
  extra_img=('w-nail', 'Nail design french con decorazione floreale'),
  faq=[('Posso portare una foto di ispirazione?', 'Certo: una foto aiuta a capire subito forma e stile che desideri.')]),
]
FAQ = [
 ('Dove si trova LashLab?', f'In {STREET} a {CITY} ({PROV}), in Valle Sabbia, a pochi minuti da Gavardo e Salò.'),
 ('Quanto costano le extension ciglia?', 'La prima applicazione costa 70 € per il One to One, 80 € per il Volume e 90 € per lo Special; i refill vanno da 35 a 50 €. Il listino completo è nella pagina Trattamenti.'),
 ('Come si prenota?', 'Su appuntamento, scrivendo su WhatsApp o chiamando il ' + TEL_SHOW + '. Dalla pagina Contatti puoi preparare il messaggio indicando trattamento e preferenze.'),
 ('Le extension rovinano le ciglia naturali?', 'No, se vengono applicate da professioniste preparate e con prodotti di qualità.'),
 ('Extension o laminazione?', 'La laminazione valorizza le tue ciglia naturali senza aggiungerne; le extension aggiungono lunghezza e volume. In consulenza ti consigliamo la scelta più adatta.'),
 ('Si possono fare due trattamenti nella stessa seduta?', 'Sì, ad esempio laminazione sopracciglia ed extension ciglia.'),
 ('Ho pelle o occhi sensibili: posso fare i trattamenti?', 'Segnalalo quando prenoti: valutiamo insieme il trattamento e i prodotti più adatti.'),
]
PRICES = {
 'extension-ciglia': [('Extension ciglia', [('Prima applicazione One to One', 70), ('Prima applicazione Volume', 80), ('Prima applicazione Special', 90), ('Refill One to One', 35), ('Refill Volume', 45), ('Refill Special', 50)]),
                      ('Applicazioni extra', [('Ciglia colorate', 5), ('Ciglia glitter', 5), ('Brillante', 5)])],
 'laminazione': [('Sopracciglia', [('Laminazione sopracciglia', 45)])],
 'henne-sopracciglia': [('Sopracciglia', [('Progettazione sopracciglia + henné', 60), ('Refill henné', 40), ('Epilazione sopracciglia', 5)])],
}
PRICE_NOTE = {'laminazione': '<p class="note">Il prezzo della laminazione ciglia viene indicato in consulenza.</p>'}
def price_html(slug, h='h2'):
    if slug not in PRICES: return ''
    out = ''
    for title, rows in PRICES[slug]:
        out += f'<table class="prices"><caption>{title}</caption><tbody>' + ''.join(f'<tr><th scope="row">{n}</th><td>€ {p}</td></tr>' for n, p in rows) + '</tbody></table>'
    return out
def from_price(slug):
    if slug not in PRICES: return ''
    return f'<span class="from">da € {PRICES[slug][0][1][0][1]}</span>'
def listino():
    return ''.join(price_html(k) for k in PRICES) + '<p class="note">Per laminazione ciglia, microneedling, trucco permanente e unghie il prezzo viene indicato in consulenza.</p>'
def price_ld(slug, path):
    return [{'@type': 'Offer', 'name': n, 'price': f'{p}.00', 'priceCurrency': 'EUR', 'url': f'{BASE}{path}'} for _, rows in PRICES.get(slug, []) for n, p in rows]

NAV = [('/trattamenti/', 'Trattamenti'), ('/prezzi/', 'Prezzi'), ('/lo-studio/', 'Lo studio'), ('/faq/', 'Domande'), ('/contatti/', 'Contatti')]

# ---------- dati strutturati ----------
SALON = {'@type': 'BeautySalon', '@id': f'{BASE}/#lashlab', 'name': NAME, 'url': f'{BASE}/', 'telephone': TEL,
 'image': f'{BASE}/img/logo-500.webp', 'logo': f'{BASE}/img/logo-500.webp',
 'description': 'Studio di bellezza a Villanuova sul Clisi specializzato in extension ciglia, laminazione, henné sopracciglia, microneedling, trucco permanente e unghie.',
 'address': {'@type': 'PostalAddress', 'streetAddress': STREET, 'addressLocality': CITY, 'addressRegion': PROV, 'postalCode': CAP, 'addressCountry': 'IT'},
 'areaServed': ['Villanuova sul Clisi', 'Gavardo', 'Valle Sabbia', 'Salò'], 'sameAs': [IG], 'hasMap': MAPS,
 'hasOfferCatalog': {'@type': 'OfferCatalog', 'name': 'Trattamenti LashLab', 'itemListElement': [
   {'@type': 'Offer', 'itemOffered': {'@type': 'Service', '@id': f"{BASE}/{s['slug']}/#servizio", 'name': s['name'], 'url': f"{BASE}/{s['slug']}/"}} for s in SERVICES]}}
SITE = {'@type': 'WebSite', '@id': f'{BASE}/#sito', 'url': f'{BASE}/', 'name': NAME, 'inLanguage': 'it-IT', 'publisher': {'@id': f'{BASE}/#lashlab'}}

def ld(path, title, desc, crumbs, extra=()):
    g = [SALON, SITE, {'@type': 'WebPage', '@id': f'{BASE}{path}#pagina', 'url': f'{BASE}{path}', 'name': title, 'description': desc, 'inLanguage': 'it-IT', 'isPartOf': {'@id': f'{BASE}/#sito'}, 'about': {'@id': f'{BASE}/#lashlab'}}]
    if crumbs:
        g.append({'@type': 'BreadcrumbList', 'itemListElement': [{'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': f'{BASE}{u}'} for i, (u, n) in enumerate([('/', 'Home')] + crumbs)]})
    g += list(extra)
    return '<script type="application/ld+json">' + json.dumps({'@context': 'https://schema.org', '@graph': g}, ensure_ascii=False) + '</script>'

# ---------- parti comuni ----------
def head(path, title, desc, ldjson, preload=''):
    robots = 'index,follow' if INDEXABLE else 'noindex'
    return f'''<!DOCTYPE html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)}</title>
<meta name="description" content="{html.escape(desc)}">
<meta name="robots" content="{robots}">
<link rel="canonical" href="{BASE}{path}">
<meta property="og:type" content="website"><meta property="og:locale" content="it_IT"><meta property="og:site_name" content="LashLab">
<meta property="og:title" content="{html.escape(title)}"><meta property="og:description" content="{html.escape(desc)}">
<meta property="og:url" content="{BASE}{path}"><meta property="og:image" content="{BASE}/img/logo-500.webp">
<meta name="theme-color" content="#160e09">
<link rel="icon" href="/favicon.png" type="image/png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="preload" href="/assets/fonts/jost-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="/assets/fonts/cormorant-garamond-latin-400-normal.woff2" as="font" type="font/woff2" crossorigin>
{preload}<link rel="stylesheet" href="/assets/site.css?v={V}">
<script>document.documentElement.classList.add('js')</script>
<script src="/assets/site.js?v={V}" defer></script>
{ldjson}
</head>
<body>
<a class="skip" href="#contenuto">Vai al contenuto</a>
<div class="prog" id="prog" aria-hidden="true"></div><div id="cur" aria-hidden="true"></div>
'''

def header(path, home=False):
    cur = lambda u: ' aria-current="page"' if path == u else ''
    links = ''.join(f'<a href="{u}"{cur(u)}>{n}</a>' for u, n in NAV)
    mlinks = ''.join(f'<li><a href="{u}"{cur(u)}>{n}</a></li>' for u, n in [('/', 'Home')] + NAV + [('/contatti/#prenota', 'Prenota')])
    return f'''<header class="top{'' if home else ' solid'}" id="hdr"><div class="nav">
  <a class="logo" href="/" aria-label="LashLab, pagina iniziale">{img('logo', '', '44px', lazy=False)}LashLab</a>
  <nav aria-label="Principale">{links}</nav>
  <a class="btn fill" href="/contatti/#prenota">Prenota</a>
  <details class="menu"><summary aria-label="Menu"><span></span></summary><ul>{mlinks}</ul></details>
</div></header>
'''

def footer():
    sv = ''.join(f'<li><a href="/{s["slug"]}/">{s["name"]}</a></li>' for s in SERVICES)
    return f'''<div class="sticky" id="sticky"><a class="btn fill" href="{WA_GENERIC}" rel="noopener">Prenota su WhatsApp</a></div>
<footer class="foot"><div class="fin">
  <div><a class="logo" href="/">{img('logo', '', '44px')}LashLab</a>
    <address>{STREET}<br>{CAP} {CITY} ({PROV})<br><a href="tel:{TEL}">{TEL_SHOW}</a><br><a href="{IG}" rel="noopener">Instagram</a> · <a href="{MAPS}" rel="noopener">Indicazioni</a></address></div>
  <div><h2>Trattamenti</h2><ul>{sv}</ul></div>
  <div><h2>Lo studio</h2><ul><li><a href="/prezzi/">Prezzi</a></li><li><a href="/lo-studio/">Lo studio</a></li><li><a href="/faq/">Domande frequenti</a></li><li><a href="/contatti/">Contatti e prenotazione</a></li><li><a href="/privacy/">Privacy</a></li></ul></div>
</div><div class="legal"><p class="ident">LashLab è l’insegna dello studio di {STREET}, {CAP} {CITY} ({PROV}). Centro estetico di {OWNER}, P.IVA {OWNER_VAT}. {OP2} opera in autonomia all’interno dello studio, P.IVA {OP2_VAT}.</p><span>© <span id="year">2026</span> LashLab · {CITY} ({PROV})</span><span class="credit">Sito realizzato da <a href="{AGENCY}" target="_blank" rel="noopener" aria-label="DROME, sito dell'agenzia (si apre in una nuova scheda)">drome<span class="dot">.</span></a></span></div></footer>
</body></html>'''

def faq_html(items):
    return '<div class="faq">' + ''.join(f'<details><summary>{q}</summary><p>{a}</p></details>' for q, a in items) + '</div>'

def faq_ld(items):
    return {'@type': 'FAQPage', 'mainEntity': [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}} for q, a in items]}

def cards(items):
    return '<ul class="grid">' + ''.join(f'''<li class="rv"><a class="card" href="/{s['slug']}/"><div class="ph">{img(s['img'], s['alt'], '(max-width:700px) 92vw, 380px')}</div><div class="bd"><span class="tag">{s['tag']}</span><h3>{s['name']}</h3><p>{s['short']}</p>{from_price(s['slug'])}<span class="more">Scopri il trattamento →</span></div></a></li>''' for s in items) + '</ul>'

def phero(crumbs, h1, lead, cta=True):
    c = '<nav aria-label="Percorso"><ol class="crumb"><li><a href="/">Home</a></li>' + ''.join(f'<li><a href="{u}">{n}</a></li>' for u, n in crumbs[:-1]) + f'<li aria-current="page">{crumbs[-1][1]}</li></ol></nav>'
    b = '<div class="ctas"><a class="btn fill" href="/contatti/#prenota">Prenota il tuo appuntamento</a></div>' if cta else ''
    return f'<section class="phero"><div class="wrap">{c}<h1>{h1}</h1><p class="lead">{lead}</p>{b}</div></section>'

def cta_band():
    return f'''<section class="band alt"><div class="wrap" style="text-align:center"><h2>Prenota il tuo appuntamento</h2><p class="lead" style="margin:16px auto 26px">Riceviamo su appuntamento a {CITY}. Scrivici: ti rispondiamo con le disponibilità.</p><div class="ctas" style="justify-content:center"><a class="btn fill" href="{WA_GENERIC}" rel="noopener">Scrivici su WhatsApp</a><a class="btn" href="/contatti/#prenota">Componi la richiesta</a></div></div></section>'''

def booking():
    opts = ''.join(f'<option>{s["name"]}</option>' for s in SERVICES) + '<option>Vorrei una consulenza</option>'
    return f'''<section class="band alt" id="prenota"><div class="wrap bk">
  <div class="info"><h2>Prenota il tuo appuntamento</h2>
    <p class="lead">Riceviamo su appuntamento. Il modo più rapido è scriverci su WhatsApp.</p>
    <div class="ctas"><a class="btn fill" href="{WA_GENERIC}" rel="noopener">Scrivici su WhatsApp</a><a class="btn" href="tel:{TEL}">Chiama {TEL_SHOW}</a></div>
    <dl><div><dt>Indirizzo</dt><dd><a href="{MAPS}" rel="noopener">{STREET}, {CAP} {CITY} ({PROV})</a></dd></div>
    <div><dt>Telefono e WhatsApp</dt><dd><a href="tel:{TEL}">{TEL_SHOW}</a></dd></div>
    <div><dt>Instagram</dt><dd><a href="{IG}" rel="noopener">@lashlab_studio_villanuovabs</a></dd></div>
    <div><dt>Orari</dt><dd>Su appuntamento</dd></div></dl></div>
  <form class="book" id="book" data-phone="{WA}">
    <h3>Componi la richiesta</h3>
    <label for="bt">Trattamento<select id="bt" name="t">{opts}</select></label>
    <div class="two"><label for="bg">Quando preferisci<select id="bg" name="g"><option>In settimana</option><option>Sabato</option><option>Indifferente</option></select></label>
    <label for="bo">Fascia oraria<select id="bo" name="o"><option>Mattina</option><option>Pomeriggio</option><option>Indifferente</option></select></label></div>
    <p class="preview" id="wapre" aria-live="polite">Ciao LashLab! Vorrei prenotare un appuntamento.</p>
    <a class="btn fill" id="walink" href="{WA_GENERIC}" rel="noopener">Apri WhatsApp con il messaggio</a>
    <p class="note" style="margin:0">Si apre WhatsApp con il messaggio pronto: l’appuntamento è confermato solo dopo la risposta dello studio.</p>
  </form>
</div></section>'''

PAGES = {}
def page(path, title, desc, body, crumbs=None, extra_ld=(), home=False, preload=''):
    PAGES[path] = head(path, title, desc, ld(path, title, desc, crumbs or [], extra_ld), preload) + header(path, home) + f'<main id="contenuto">\n{body}\n</main>\n' + footer()

# ---------- pagine ----------
def build_pages():
    wave_txt = '  ·  '.join(s['name'] for s in SERVICES)
    # HOME
    home = f'''<section class="hero" id="top">
  <canvas id="silk" aria-hidden="true"></canvas>
  <div class="hin">
    <div id="htext">
      <p class="eyebrow">LashLab · Studio di bellezza a {CITY}</p>
      <h1>Extension ciglia, unghie e trattamenti di bellezza a {CITY}</h1>
      <p class="slogan">Bellezza che si muove con te.</p>
      <p class="lead">Trattamenti personalizzati in uno studio accogliente, a pochi minuti da Gavardo e Salò.</p>
      <div class="ctas"><a class="btn fill" href="/contatti/#prenota">Prenota il tuo appuntamento</a><a class="btn" href="/trattamenti/">Esplora i trattamenti</a></div>
    </div>
    <div class="medal" id="medal" aria-hidden="true"><div class="halo"></div>
      <svg class="ring" viewBox="0 0 300 300"><defs><path id="circ" d="M150 150 m-132 0 a132 132 0 1 1 264 0 a132 132 0 1 1 -264 0"/></defs><text><textPath href="#circ">EXTENSION CIGLIA · LAMINAZIONE · HENNÉ · MICRONEEDLING · NAIL DESIGN · </textPath></text></svg>
      <div class="disc">{img('logo', '', '(max-width:860px) 58vw, 420px', lazy=False)}</div></div>
  </div>
</section>
<div class="wave" aria-hidden="true"><svg viewBox="0 0 1440 160" preserveAspectRatio="none"><path id="wpath" d="M-200 70 C 100 10, 300 130, 600 70 S 1100 10, 1400 70 S 1900 130, 2200 70" fill="none"/><text><textPath id="wtext" href="#wpath" startOffset="0">{wave_txt}</textPath></text><path class="bot" d="M0 160 L0 130 C 360 100, 720 160, 1080 128 S 1440 120, 1440 120 L1440 160Z"/></svg></div>
<section class="band" id="trattamenti"><div class="wrap">
  <div class="head rv"><h2>I trattamenti</h2><p>Ogni trattamento parte da una consulenza: ascoltiamo cosa desideri e lo adattiamo a te.</p></div>
  {cards(SERVICES)}
</div></section>
<section class="band alt" id="prezzi"><div class="wrap narrow"><h2 class="rv">Prezzi</h2>{listino()}<p style="margin-top:22px"><a class="btn fill" href="/contatti/#prenota">Prenota il tuo appuntamento</a></p></div></section>
<section class="quote" id="quote"><figure><span class="ql" id="ql" aria-hidden="true"></span><blockquote id="qtext" lang="en">My life may not be perfect, but my lashes are.</blockquote><figcaption>La frase sulla parete dello studio</figcaption></figure></section>
<section class="band alt"><div class="wrap">
  <div class="head rv"><h2>Lavori reali</h2><p>Risultati realizzati in studio. Altri lavori sul nostro <a href="{IG}" rel="noopener">profilo Instagram</a>.</p></div>
  <div class="works">{''.join(f'<figure class="photo rv">{img(n, a, "(max-width:860px) 46vw, 290px")}</figure>' for n, a in [('w-eye', 'Extension ciglia effetto volume'), ('w-brow', 'Sopracciglia definite ed extension ciglia'), ('w-pen', 'Labbra dopo la dermopigmentazione'), ('w-nail', 'Nail design french con decorazione floreale')])}</div>
</div></section>
<section class="band"><div class="wrap split">
  <figure class="photo tall" id="scene">{img('s-1', 'L’angolo d’attesa di LashLab con poltroncine in velluto, lampada e la frase sulla parete', '(max-width:860px) 92vw, 560px')}</figure>
  <div><h2 class="rv">Lo studio</h2><p class="lead rv">Luci calde, un angolo d’attesa accogliente e cabine luminose e ordinate: ogni appuntamento è un momento solo per te.</p>
    <ol class="steps"><li class="rv"><div><h3>Consulenza</h3><p>Valutiamo forma dell’occhio, ciglia, pelle o unghie e scegliamo insieme il risultato.</p></div></li>
    <li class="rv"><div><h3>Trattamento</h3><p>Prodotti professionali e tecnica precisa, con calma e senza fretta.</p></div></li>
    <li class="rv"><div><h3>Mantenimento</h3><p>Ti consigliamo come curare il risultato e quando tornare per il ritocco.</p></div></li></ol>
    <p style="margin-top:26px"><a class="btn" href="/lo-studio/">Visita lo studio</a></p></div>
</div></section>
<section class="band alt"><div class="wrap"><h2 class="rv" style="text-align:center">Domande frequenti</h2>{faq_html(FAQ[:5])}<p style="text-align:center;margin-top:28px"><a class="btn" href="/faq/">Tutte le domande</a></p></div></section>
<section class="band"><div class="wrap split">
  <div><h2 class="rv">Dove siamo</h2><p class="lead rv">{STREET}, {CAP} {CITY} ({PROV}). In Valle Sabbia, a pochi minuti da Gavardo e Salò.</p><p><a class="btn" href="{MAPS}" rel="noopener">Apri le indicazioni</a></p></div>
  <figure class="photo wide rv">{img('s-3', 'Cabina trattamenti di LashLab con lettino e grande orologio a parete', '(max-width:860px) 92vw, 600px')}</figure>
</div></section>
{booking()}'''
    page('/', 'LashLab | Extension Ciglia e Beauty Studio a Villanuova sul Clisi',
         'LashLab, studio di bellezza a Villanuova sul Clisi, vicino a Gavardo. Extension ciglia, laminazione, unghie e trattamenti viso. Prenota il tuo appuntamento.',
         home, home=True, extra_ld=[faq_ld(FAQ[:5])],
         preload='<link rel="preload" as="image" href="/img/logo-500.webp" imagesrcset="/img/logo-96.webp 96w, /img/logo-240.webp 240w, /img/logo-500.webp 500w" imagesizes="(max-width:860px) 58vw, 420px">\n')

    # CATALOGO
    page('/trattamenti/', 'Trattamenti di Bellezza a Villanuova sul Clisi | LashLab',
         'Tutti i trattamenti LashLab a Villanuova sul Clisi: extension ciglia, laminazione, henné sopracciglia, microneedling, trucco permanente, unghie.',
         phero([('/trattamenti/', 'Trattamenti')], 'I trattamenti LashLab', 'Ciglia, sopracciglia, viso, mani: scegli il trattamento e scopri come lavoriamo.') +
         f'<section class="band"><div class="wrap">{cards(SERVICES)}</div></section>' + '<section class="band alt" id="listino"><div class="wrap narrow"><h2>Listino prezzi</h2>' + listino() + '</div></section>' + cta_band(), crumbs=[('/trattamenti/', 'Trattamenti')])

    # PREZZI
    page('/prezzi/', 'Prezzi e Listino | LashLab Villanuova sul Clisi',
         'Listino prezzi LashLab a Villanuova sul Clisi: extension ciglia da 70 €, refill da 35 €, laminazione sopracciglia 45 €, henné sopracciglia 60 €.',
         phero([('/prezzi/', 'Prezzi')], 'Prezzi', 'Il listino dei trattamenti LashLab.') + f'<section class="band"><div class="wrap narrow">{listino()}</div></section>' + cta_band(), crumbs=[('/prezzi/', 'Prezzi')])

    # SERVIZI
    for s in SERVICES:
        path = f"/{s['slug']}/"; crumbs = [('/trattamenti/', 'Trattamenti'), (path, s['name'])]
        extra = f'<figure class="real"><div class="photo wide">{img(*s["extra_img"], "(max-width:860px) 92vw, 520px")}</div><figcaption>{s["extra_img"][1]}: un lavoro realizzato in studio.</figcaption></figure>' if s.get('extra_img') else ''
        care = f'''<section class="band dark"><div class="wrap split top"><div><h2>Dopo le extension</h2><p>Pochi gesti fanno durare il risultato più a lungo.</p></div><ul class="ticks">{''.join(f'<li>{c}</li>' for c in s['care'])}</ul></div></section>''' if s.get('care') else ''
        others = [o for o in SERVICES if o is not s][:3]
        body = phero(crumbs, s.get('h1', s['name']) + ' a ' + CITY, s['lead']) + f'''
<section class="band"><div class="wrap split top">
  <div><figure class="photo wide">{img(s['img'], s['alt'], '(max-width:860px) 92vw, 520px', lazy=False)}</figure>{extra}</div>
  <div class="prose">{s['body']}<p style="margin-top:28px"><a class="btn fill" href="/contatti/?t={s['name'].replace(' ', '%20')}#prenota">Prenota {s['name'].lower()}</a></p></div>
</div></section>
{care}
{f'<section class="band" id="prezzi"><div class="wrap narrow"><h2>Prezzi</h2>{price_html(s["slug"])}{PRICE_NOTE.get(s["slug"], "")}</div></section>' if s['slug'] in PRICES else ''}
<section class="band alt"><div class="wrap"><h2 style="text-align:center">Domande su {s['name'].lower()}</h2>{faq_html(s['faq'])}</div></section>
<section class="band"><div class="wrap"><div class="head"><h2>Altri trattamenti</h2><p><a href="/trattamenti/">Vedi tutti i trattamenti</a></p></div>{cards(others)}</div></section>
{cta_band()}'''
        svc_ld = {'@type': 'Service', '@id': f'{BASE}{path}#servizio', 'name': s['name'], 'description': s['short'], 'url': f'{BASE}{path}', 'provider': {'@id': f'{BASE}/#lashlab'}, 'areaServed': SALON['areaServed'], 'image': f"{BASE}/img/{s.get('extra_img', (s['img'],))[0]}-800.webp"}
        if s['slug'] in PRICES: svc_ld['offers'] = price_ld(s['slug'], path)
        page(path, s['title'], s['desc'], body, crumbs=crumbs, extra_ld=[svc_ld, faq_ld(s['faq'])])

    # STUDIO
    page('/lo-studio/', 'Lo Studio LashLab a Villanuova sul Clisi',
         'Scopri lo studio LashLab in Via Bruno Corti 13 a Villanuova sul Clisi: angolo d’attesa, cabine trattamenti e come si svolge un appuntamento.',
         phero([('/lo-studio/', 'Lo studio')], 'Lo studio LashLab', f'Uno spazio caldo e curato in {STREET}, a {CITY}.') + f'''
<section class="band"><div class="wrap split">
  <figure class="photo tall">{img('s-1', 'L’angolo d’attesa di LashLab con poltroncine in velluto, lampada e la frase sulla parete', '(max-width:860px) 92vw, 560px', lazy=False)}</figure>
  <div class="prose"><h2>Un momento solo per te</h2><p>Ti accogliamo in un angolo d’attesa con poltroncine in velluto e luce calda. Sulla parete, la frase che ci rappresenta: <em lang="en">My life may not be perfect, but my lashes are.</em></p>
  <p>Le cabine sono luminose e ordinate, con lettini dedicati e luce ad anello per lavorare con precisione su ogni dettaglio.</p>
  <h2>Come si svolge un appuntamento</h2><ol class="steps"><li><div><h3>Consulenza</h3><p>Valutiamo insieme punto di partenza e risultato desiderato.</p></div></li><li><div><h3>Trattamento</h3><p>Prodotti professionali e tecnica precisa, senza fretta.</p></div></li><li><div><h3>Mantenimento</h3><p>Indicazioni per la cura a casa e per il ritocco.</p></div></li></ol></div>
</div>
<div class="wrap gal">
  <figure class="photo">{img('s-2', 'Applicazione di extension ciglia in cabina, sotto la luce ad anello', '(max-width:860px) 30vw, 380px')}</figure>
  <figure class="photo">{img('s-3', 'Cabina trattamenti con lettino e grande orologio a parete', '(max-width:860px) 30vw, 380px')}</figure>
  <figure class="photo">{img('s-4', 'Dettaglio della parete dello studio con la frase sulle ciglia', '(max-width:860px) 30vw, 380px')}</figure>
</div></section>''' + cta_band(), crumbs=[('/lo-studio/', 'Lo studio')])

    # FAQ
    allfaq = FAQ + [q for s in SERVICES for q in s['faq'] if q[0] not in {f[0] for f in FAQ}]
    page('/faq/', 'Domande Frequenti | LashLab Villanuova sul Clisi',
         'Risposte alle domande più frequenti su extension ciglia, laminazione, trucco permanente, microneedling e prenotazioni da LashLab.',
         phero([('/faq/', 'Domande frequenti')], 'Domande frequenti', 'Le risposte ai dubbi più comuni prima di prenotare.', cta=False) +
         f'<section class="band"><div class="wrap">{faq_html(allfaq)}</div></section>' + cta_band(), crumbs=[('/faq/', 'Domande frequenti')], extra_ld=[faq_ld(allfaq)])

    # CONTATTI
    page('/contatti/', 'Contatti e Prenotazioni | LashLab Villanuova sul Clisi',
         'Prenota da LashLab: Via Bruno Corti 13, Villanuova sul Clisi (BS). Telefono e WhatsApp 351 758 1911. Riceviamo su appuntamento.',
         phero([('/contatti/', 'Contatti')], 'Contatti e prenotazioni', f'{STREET}, {CAP} {CITY} ({PROV}). Riceviamo su appuntamento.', cta=False) + booking(), crumbs=[('/contatti/', 'Contatti')])

    # PRIVACY
    page('/privacy/', 'Privacy | LashLab', 'Informativa sul trattamento dei dati personali del sito LashLab.',
         phero([('/privacy/', 'Privacy')], 'Privacy', 'Come questo sito tratta i tuoi dati.', cta=False) + f'''
<section class="band"><div class="wrap prose">
<h2>Chi siamo</h2><p>LashLab è l’insegna dello studio di {STREET}, {CAP} {CITY} ({PROV}). Il centro estetico è di {OWNER} (P.IVA {OWNER_VAT}); {OP2} (P.IVA {OP2_VAT}) opera in autonomia all’interno dello studio.</p>
<h2>Titolare del trattamento</h2><p>Titolare dei dati trattati attraverso questo sito è {OWNER}, {STREET}, {CAP} {CITY} ({PROV}). Per ogni richiesta: {CONTACT}{TEL_SHOW}. Quando prenoti o vieni seguita da una delle due professioniste, i dati necessari all’appuntamento sono trattati dalla professionista che ti segue, ciascuna per la propria attività.</p>
<h2>Dati raccolti dal sito</h2><p>Questo sito non ha aree riservate, non usa cookie di profilazione e non salva sul proprio server i dati inseriti. Il modulo di prenotazione compone un messaggio sul tuo dispositivo: nulla viene inviato finché non scegli tu di spedirlo con WhatsApp.</p>
<h2>WhatsApp, telefono e Instagram</h2><p>Se ci scrivi o ci chiami, trattiamo i dati che ci comunichi (nome, numero, contenuto del messaggio) solo per rispondere e gestire l’appuntamento. WhatsApp e Instagram sono servizi di Meta, che tratta i dati secondo le proprie informative.</p>
<h2>Servizi tecnici di terze parti</h2><p>Il sito è ospitato da Vercel, che per ragioni tecniche e di sicurezza registra i dati di connessione (ad esempio l’indirizzo IP). I caratteri tipografici sono ospitati su questo stesso sito: per mostrarli il tuo browser non si collega ad altri servizi.</p>
<h2>I tuoi diritti</h2><p>Puoi chiedere in ogni momento accesso, rettifica o cancellazione dei dati che ci hai comunicato, contattandoci ai recapiti indicati sopra. Hai inoltre diritto di proporre reclamo al Garante per la protezione dei dati personali.</p>
</div></section>''', crumbs=[('/privacy/', 'Privacy')])

def write_all():
    if OUT.exists(): shutil.rmtree(OUT)
    (OUT / 'assets').mkdir(parents=True)
    make_images(); build_pages()
    shutil.copytree(ROOT / 'src/fonts', OUT / 'assets/fonts'); shutil.copy(ROOT / 'src/site.css', OUT / 'assets/site.css'); shutil.copy(ROOT / 'src/site.js', OUT / 'assets/site.js')
    for path, doc in PAGES.items():
        # il messaggio WhatsApp precompilato indica la pagina di partenza: si capisce da dove arrivano le richieste senza statistiche né cookie
        label = 'pagina iniziale' if path == '/' else path.strip('/').replace('-', ' ')
        doc = doc.replace(WA_GENERIC, WA_GENERIC + quote(f' (Dal sito: {label})'))
        d = OUT / path.strip('/'); d.mkdir(parents=True, exist_ok=True); (d / 'index.html').write_text(doc, encoding='utf-8')
    nf = head('/404', 'Pagina non trovata | LashLab', 'La pagina cercata non esiste.', '') + header('/404') + '<main id="contenuto">' + phero([('/404', 'Pagina non trovata')], 'Pagina non trovata', 'La pagina che cerchi non esiste o è stata spostata.', cta=False) + '<section class="band"><div class="wrap"><p><a class="btn fill" href="/">Torna alla pagina iniziale</a> <a class="btn" href="/trattamenti/">Vedi i trattamenti</a></p></div></section></main>' + footer()
    (OUT / '404.html').write_text(nf.replace('<link rel="canonical" href="' + BASE + '/404">\n', ''), encoding='utf-8')
    (OUT / 'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' + ''.join(f'  <url><loc>{BASE}{p}</loc></url>\n' for p in PAGES) + '</urlset>\n')
    (OUT / 'robots.txt').write_text(f'User-agent: *\nAllow: /\n\nSitemap: {BASE}/sitemap.xml\n')
    print(len(PAGES), 'pagine;', sum(f.stat().st_size for f in OUT.rglob('*') if f.is_file()) // 1024, 'KB totali')

if __name__ == '__main__':
    write_all()
