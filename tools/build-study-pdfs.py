"""
build-study-pdfs.py: builds the downloadable "MCQ Book" PDF for every live subject.

For each content/<id>/subject.json that has a "studyPdf" file name, it writes content/<id>/<studyPdf>:
cover page, contents with page numbers, PDF bookmarks, then every test of the subject in the same
grouping as the portal (Unit 1-5, Full Mock), each question with its answer and explanation.

Upload the resulting PDFs into the Google Drive folder named in CONFIG.STUDY.FOLDER_NAME.

Needs Python 3, Playwright and pypdf (pip install playwright pypdf) and Google Chrome or Chromium.
    python tools/build-study-pdfs.py                 # all subjects
    python tools/build-study-pdfs.py eh df           # only these subjects
    CHROME=/path/to/chrome python tools/build-study-pdfs.py
"""
import html
import json
import os
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / 'content'
E = html.escape
THEMES = {'csf': ('#2c56e8', '#eef2ff', '#1f3fbf'), 'eh': ('#d8481b', '#fff1ec', '#a8350f'), 'df': ('#0f8a6a', '#e8f7f2', '#0b6b52')}
DEFAULT_THEME = ('#2c56e8', '#eef2ff', '#1f3fbf')


def css(theme):
    main, soft, dark = theme
    return f"""
@page {{ size: A4; }}
* {{ box-sizing: border-box; }}
body {{ font-family: 'Segoe UI', Roboto, Arial, sans-serif; font-size: 10pt; color: #1a1f2e; line-height: 1.38; margin: 0; }}
.cover {{ height: 250mm; display: flex; flex-direction: column; justify-content: center; page-break-after: always; }}
.cover .code {{ display: inline-block; align-self: flex-start; font-weight: 800; font-size: 15pt; padding: 7px 14px; border-radius: 10px; background: {soft}; color: {dark}; }}
.cover h1 {{ font-size: 28pt; margin: 14px 0 6px; color: #12172b; }}
.cover .sub {{ font-size: 13pt; color: #5a6479; margin: 0 0 26px; }}
.cover .how {{ font-size: 10pt; color: #3b4458; max-width: 150mm; }}
.cover .how b.ok {{ color: #0d6b3d; }}
.cover .site {{ margin-top: 30px; font-size: 9pt; color: #8a93a6; }}
.toc {{ page-break-after: always; }}
.toc h2 {{ font-size: 18pt; margin: 0 0 14px; }}
.toc a {{ display: flex; gap: 8px; color: #1a1f2e; text-decoration: none; padding: 6px 0; border-bottom: 1px dotted #d5dae6; }}
.toc a .t {{ flex: 1; }} .toc a .n {{ color: #5a6479; }} .toc a .p {{ width: 34px; text-align: right; font-weight: 600; }}
.test {{ page-break-before: always; }}
.thead {{ padding: 9px 13px; border-radius: 6px; margin: 0 0 10px; background: {soft}; color: {dark}; border-left: 5px solid {main}; }}
.thead .k {{ font-size: 8.5pt; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; opacity: .85; }}
.thead h2 {{ font-size: 15pt; margin: 1px 0 0; }}
.q {{ page-break-inside: avoid; padding: 7px 0 8px; border-bottom: 1px solid #e8ebf2; }}
.qt {{ font-weight: 600; margin-bottom: 4px; }}
.qt .n {{ display: inline-block; min-width: 28px; font-weight: 700; color: {main}; }}
.tag {{ font-size: 7.5pt; font-weight: 700; color: #5a6479; background: #f1f3f8; border-radius: 3px; padding: 0 5px; margin-left: 6px; }}
.opts {{ display: grid; grid-template-columns: 1fr 1fr; gap: 2px 14px; margin: 0 0 4px 28px; }}
.opts.one {{ grid-template-columns: 1fr; }}
.o {{ color: #3b4458; }} .o.ok {{ color: #0d6b3d; font-weight: 700; }} .o b {{ display: inline-block; width: 16px; }}
.e {{ margin-left: 28px; font-size: 9pt; color: #3b4458; background: #f4f8f5; border-left: 3px solid #137a46; padding: 3px 8px; border-radius: 3px; }}
"""


def tests_of(meta):
    return [t for sec in meta.get('sections', []) for t in sec.get('tests', [])]


def build_html(meta, bank, pages):
    tests = tests_of(meta)
    total = sum(len(bank.get(t['set'], [])) for t in tests)
    out = [f"<!doctype html><html><head><meta charset='utf-8'><title>{E(meta['code'])} MCQ Book</title>"
           f"<style>{css(THEMES.get(meta['id'], DEFAULT_THEME))}</style></head><body>"]
    out.append(f"<section class='cover'><span class='code'>{E(meta['code'])}</span><h1>{E(meta['name'])}</h1>"
               f"<p class='sub'>MCQ Book · {total} questions with answers and explanations</p>"
               "<div class='how'><p>The questions are grouped exactly like the tests on the portal: one section per unit test, "
               "then the Full Mock Test. The correct option is in <b class='ok'>green with ✓</b>, followed by a short explanation.</p>"
               "<p>In the online tests the questions and options appear in a different order, so learn the answer, not its letter.</p></div>"
               "<p class='site'>MCA Cyber Practice Portal · anshpatel4204.github.io/cyberSecurity_Quiz</p></section>")
    out.append("<section class='toc'><h2>Contents</h2>")
    for t in tests:
        n = len(bank.get(t['set'], []))
        out.append(f"<a href='#{E(t['id'])}'><span class='t'>{E(t['title'])}</span><span class='n'>{n} MCQs</span>"
                   f"<span class='p'>{pages.get(t['id'], '')}</span></a>")
    out.append("</section>")
    for t in tests:
        qs = bank.get(t['set'], [])
        out.append(f"<section class='test' id='{E(t['id'])}'><div class='thead'>"
                   f"<div class='k'>{E(meta['code'])} · TEST · {len(qs)} MCQS · {t['minutes']} MIN · {E(t['id'].upper())}</div>"
                   f"<h2>{E(t['title'])}</h2></div>")
        for i, q in enumerate(qs, 1):
            longest = max(len(v) for v in q['o'].values())
            opts = ''.join(f"<div class='o{' ok' if k == q['a'] else ''}'><b>{k.upper()}.</b>{E(q['o'][k])}{' ✓' if k == q['a'] else ''}</div>"
                           for k in 'abcd')
            tag = f"<span class='tag'>Unit {q['unit']}</span>" if t.get('unit') is None else ''
            out.append(f"<div class='q'><div class='qt'><span class='n'>{i}.</span>{E(q['q'])}{tag}</div>"
                       f"<div class='opts{' one' if longest > 44 else ''}'>{opts}</div><div class='e'>{E(q['e'])}</div></div>")
        out.append("</section>")
    out.append("</body></html>")
    return ''.join(out)


def render(browser, html_text, dst, code):
    with tempfile.NamedTemporaryFile('w', suffix='.html', delete=False, encoding='utf-8') as f:
        f.write(html_text)
        src = f.name
    try:
        page = browser.new_page()
        page.goto(Path(src).as_uri())
        page.wait_for_load_state('load')
        page.pdf(path=str(dst), format='A4', print_background=True, display_header_footer=True, header_template='<div></div>',
                 footer_template=f'<div style="font-size:8px;color:#888;width:100%;text-align:center">{E(code)} MCQ Book · page '
                                 '<span class="pageNumber"></span> of <span class="totalPages"></span></div>',
                 margin={'top': '14mm', 'bottom': '16mm', 'left': '14mm', 'right': '14mm'})
        page.close()
    finally:
        os.unlink(src)


def find_pages(pdf, meta):
    found = {}
    for idx, page in enumerate(PdfReader(str(pdf)).pages):
        text = (page.extract_text() or '').upper()
        for t in tests_of(meta):
            if t['id'] not in found and f"· {t['id'].upper()}" in text:
                found[t['id']] = idx + 1
    return found


def build(browser, sid):
    folder = CONTENT / sid
    meta = json.loads((folder / 'subject.json').read_text(encoding='utf-8'))
    if meta.get('status') != 'live' or not meta.get('studyPdf'):
        print(f'  {sid}: skipped (not live or no "studyPdf" in subject.json)')
        return
    bank = json.loads((folder / 'question-bank.json').read_text(encoding='utf-8'))
    dst = folder / meta['studyPdf']
    render(browser, build_html(meta, bank, {}), dst, meta['code'])          # pass 1: find where each test starts
    pages = find_pages(dst, meta)
    render(browser, build_html(meta, bank, pages), dst, meta['code'])       # pass 2: contents with page numbers
    if find_pages(dst, meta) != pages:
        raise SystemExit(f'{sid}: page numbers moved between passes')
    reader = PdfReader(str(dst))
    writer = PdfWriter()
    writer.append(reader)
    for t in tests_of(meta):
        if t['id'] in pages:
            writer.add_outline_item(t['title'], pages[t['id']] - 1)
    writer.add_metadata({'/Title': f"{meta['code']} MCQ Book · {meta['name']}", '/Author': 'MCA Cyber Practice Portal'})
    writer.page_mode = '/UseOutlines'
    with open(dst, 'wb') as f:
        writer.write(f)
    print(f"  {sid}: {dst.relative_to(ROOT)} · {len(reader.pages)} pages · {dst.stat().st_size // 1024} KB")


def main():
    wanted = sys.argv[1:] or sorted(p.name for p in CONTENT.iterdir() if (p / 'subject.json').exists() and not p.name.startswith('_'))
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
        for sid in wanted:
            build(browser, sid)
        browser.close()


if __name__ == '__main__':
    main()
