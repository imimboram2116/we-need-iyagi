#!/usr/bin/env python3
"""비공개 문서 하나를 회차 대본 페이지(build_ep.py)와 같은 디자인의 HTML로 만든다.

넓은 표(열 5개 이상)는 본문 폭을 벗어나 화면 너비로 펼치고, 칸마다 최소 너비를 준다.
암호화는 sync.sh가 이 결과물에 staticrypt를 걸어서 한다.

사용: python3 _src/build_doc.py <입력.md> <출력.html> "<제목>" ["<오늘의 질문>"] ["<대화하는 사람들>"]
"""
import html
import re
import sys
from pathlib import Path

from build_ep import CHANNEL, TEMPLATE, md_to_html

HEAD = TEMPLATE.split("<body")[0]

SCRIPT = """<script>
// 넓은 표를 아래로 내리면 이름 줄(머리 행)이 화면 위에 따라붙는다. 가로 스크롤도 맞춰 움직인다.
(function(){
  var wrap=document.querySelector('.tbl.wide'); if(!wrap) return;
  var table=wrap.querySelector('table'), head=table.querySelector('thead');
  var box=document.createElement('div'); box.id='tbl-float';
  var t=document.createElement('table'); t.appendChild(head.cloneNode(true)); box.appendChild(t); document.body.appendChild(box);
  var topH=56;
  function sync(){
    var src=head.querySelectorAll('th'), dst=t.querySelectorAll('th');
    src.forEach(function(th,i){ var w=th.getBoundingClientRect().width+'px'; dst[i].style.width=w; dst[i].style.minWidth=w; dst[i].style.maxWidth=w; });
    t.style.width=table.getBoundingClientRect().width+'px';
  }
  function place(){
    var r=wrap.getBoundingClientRect(), hr=head.getBoundingClientRect();
    var show=hr.top<topH && r.bottom>topH+hr.height*2;
    box.style.display=show?'block':'none';
    if(!show) return;
    box.style.left=r.left+'px'; box.style.width=wrap.clientWidth+'px';
    t.style.transform='translateX('+(-wrap.scrollLeft)+'px)';
    t.querySelector('th').style.transform='translateX('+wrap.scrollLeft+'px)';
  }
  sync(); place();
  window.addEventListener('scroll',place,{passive:true});
  wrap.addEventListener('scroll',place,{passive:true});
  window.addEventListener('resize',function(){ sync(); place(); });
})();
</script>"""

STYLE = """<style>
.doc h2{font-family:'Noto Serif KR',serif;font-size:1.5rem;line-height:2.25rem;font-weight:700;margin:3rem 0 1rem;padding-bottom:.25rem;border-bottom:1px solid rgba(222,192,184,.5);scroll-margin-top:5rem}
.doc h3{font-family:'Noto Serif KR',serif;font-size:1.2rem;line-height:1.875rem;font-weight:700;color:#973313;margin:2.25rem 0 .75rem;padding-bottom:.375rem;border-bottom:1.5px solid #dec0b8;scroll-margin-top:5rem}
.doc p{margin:.75rem 0}
.doc ul,.doc ol{padding-left:1.25rem;margin:.5rem 0} .doc ul{list-style:disc} .doc ol{list-style:decimal} .doc li{margin:.25rem 0}
.doc strong{font-weight:700;color:#1c1c18}
.doc hr{border-color:rgba(222,192,184,.6);margin:2.5rem 0}
.doc code{font-size:.9em;background:#f0eee8;padding:0 .25rem;border-radius:3px}
.doc .tbl{overflow:auto;margin:1rem 0;border:1px solid #dec0b8;border-radius:.5rem;background:#fff}
.doc table{border-collapse:separate;border-spacing:0;font-size:.95rem;line-height:1.55rem}
.doc th,.doc td{padding:.6rem .8rem;vertical-align:top;text-align:left;border-bottom:1px solid #ebe8e2;border-right:1px solid #ebe8e2}
.doc th{background:#f0eee8;font-weight:700;white-space:nowrap}
.doc .tbl.wide{position:relative;width:min(calc(100vw - 2rem),96rem);left:50%;transform:translateX(-50%)}
.doc .tbl table{width:100%}
.doc .tbl.wide th,.doc .tbl.wide td{min-width:15rem;max-width:26rem}
.doc .tbl.wide thead th{position:sticky;top:0;z-index:2}
.doc .tbl.wide th:first-child,.doc .tbl.wide td:first-child{min-width:9rem;max-width:11rem;position:sticky;left:0;background:#f6f3ed;font-weight:600;z-index:1}
.doc .tbl.wide thead th:first-child{z-index:3;background:#f0eee8}
.doc .tbl.wide tbody tr:hover td{background:#fcf6ef}
#tbl-float{position:fixed;top:3.5rem;z-index:40;overflow:hidden;display:none;border:1px solid #dec0b8;border-bottom:2px solid #dec0b8;border-radius:.5rem .5rem 0 0;box-shadow:0 2px 8px rgba(0,0,0,.06)}
#tbl-float table{border-collapse:separate;border-spacing:0;font-size:.95rem;line-height:1.55rem;table-layout:fixed}
#tbl-float th{padding:.6rem .8rem;text-align:left;background:#f0eee8;font-weight:700;white-space:nowrap;border-right:1px solid #ebe8e2}
#tbl-float th:first-child{position:sticky;left:0;z-index:1}
</style>"""


def slug(i):
    return f"h{i}"


def build(md, title, question, cast):
    body = md_to_html(md)
    body = re.sub(r"^<h1>.*?</h1>\s*", "", body, count=1, flags=re.S)  # 제목은 머리에 따로 쓴다

    # 표: 열 5개 이상이면 넓게. 넓은 표 칸 안의 " / "(여러 줄 답을 이어 붙인 것)는 줄바꿈으로
    def table(m):
        t = m.group(0)
        head = re.search(r"<thead>.*?</thead>", t, re.S)
        cols = len(re.findall(r"<th", head.group(0))) if head else 0
        if cols >= 5:
            t = re.sub(r"(<td[^>]*>)(.*?)(</td>)", lambda c: c.group(1) + c.group(2).replace(" / ", "<br>") + c.group(3), t, flags=re.S)
            return f"<div class='tbl wide'>{t}</div>"
        return f"<div class='tbl'>{t}</div>"

    body = re.sub(r"<table>.*?</table>", table, body, flags=re.S)

    # 목차용 id
    toc = []
    n = 0

    def head_id(m):
        nonlocal n
        n += 1
        level, text = m.group(1), m.group(2)
        plain = re.sub(r"<[^>]+>", "", text)
        indent = "" if level == "2" else " pl-space-md text-secondary"
        toc.append(f"<li class='{indent.strip()}'><a class='hover:text-primary' href='#{slug(n)}'>{plain}</a></li>")
        return f"<h{level} id='{slug(n)}'>{text}</h{level}>"

    body = re.sub(r"<h([23])[^>]*>(.*?)</h\1>", head_id, body, flags=re.S)

    hero = ""
    if question:
        hero = (
            "<section class='my-space-xl flex flex-col items-center text-center'>"
            "<div class='w-8 h-0.5 bg-primary mb-space-md opacity-80'></div>"
            "<span class='font-label-sm text-label-sm tracking-widest text-primary font-semibold mb-space-sm'>오늘의 질문</span>"
            "<h1 class='font-headline-hero text-headline-hero-mobile sm:text-headline-hero max-w-[42rem]'>"
            f"<span class='text-outline-variant mr-1'>“</span>{html.escape(question)}<span class='text-outline-variant ml-1'>”</span></h1>"
            "<div class='w-8 h-0.5 bg-outline-variant mt-space-md'></div></section>"
        )
    info = (
        "<div class='bg-surface-container-low px-5 py-4 rounded-lg text-[15px] leading-6 text-on-surface-variant flex flex-col gap-1.5'>"
        f"<div><span class='font-semibold text-on-surface'>문서</span>, {html.escape(title)}</div>"
        + (f"<div><span class='font-semibold text-on-surface'>대화하는 사람들</span>, {html.escape(cast)}</div>" if cast else "")
        + "</div>"
    )
    toc_html = (
        "<details class='my-space-lg bg-surface-container-low rounded-lg px-space-md py-space-sm'>"
        f"<summary class='cursor-pointer font-label-md text-label-md font-semibold'>목차, {sum(1 for t in toc if 'pl-' not in t)}개 장</summary>"
        f"<ol class='mt-space-sm flex flex-col gap-space-xs text-sm'>{''.join(toc)}</ol></details>"
    )
    return (
        HEAD.format(ep_label="", title=html.escape(title)).replace("<title> ", "<title>")
        + STYLE
        + "<body class='bg-surface text-on-surface antialiased font-body-md'>"
        "<header class='sticky top-0 z-50 bg-surface/90 backdrop-blur-md shadow-[0_1px_8px_rgba(0,0,0,0.04)]'>"
        "<div class='h-14 max-w-[45rem] mx-auto px-margin md:px-margin-tablet flex items-center justify-between'>"
        "<a class='font-headline-sm text-headline-sm hover:text-primary' href='./'>&lt;이야기가 필요해&gt;</a>"
        "<nav class='flex items-center gap-space-md font-label-md text-label-md text-on-surface-variant'>"
        "<a class='hover:text-on-surface' href='docs.html'>전체 문서</a>"
        f"<a class='hover:text-on-surface' href='{CHANNEL}' target='_blank' rel='noopener noreferrer'>유튜브</a></nav></div></header>"
        "<main class='max-w-[45rem] mx-auto px-margin md:px-margin-tablet py-space-xl'>"
        f"<div class='font-label-sm text-label-sm text-secondary tracking-wider'><span class='text-primary font-semibold'>{html.escape(title)}</span></div>"
        + hero + info + toc_html
        + f"<div class='doc font-body-md text-[1rem] leading-7 text-on-surface'>{body}</div>"
        "<div class='text-center my-space-xl'><a class='font-label-md text-label-md text-secondary hover:text-primary' href='./'>← 첫 화면으로</a></div>"
        "</main>" + SCRIPT + "</body></html>\n"
    )


def main():
    src, out, title = sys.argv[1], sys.argv[2], sys.argv[3]
    question = sys.argv[4] if len(sys.argv) > 4 else ""
    cast = sys.argv[5] if len(sys.argv) > 5 else ""
    Path(out).write_text(build(Path(src).read_text(encoding="utf-8"), title, question, cast), encoding="utf-8")


if __name__ == "__main__":
    main()
