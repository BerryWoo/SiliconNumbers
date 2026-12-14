"""Check localized UI and storage using the actual build, without a live AI provider."""
import re
from playwright.sync_api import sync_playwright, expect
from browser import CHROME, URL

# Independent expectations for each picker value.
labels = {
    'zh-CN': ('设置', '画布 1', '滑块', '分享计算稿纸', '使用指南', '除数不能为零'),
    'zh-TW': ('設定', '畫布 1', '滑桿', '分享計算草稿紙', '使用指南', '除數不能為零'),
    'en': ('Settings', 'Canvas 1', 'Slider', 'Share your canvas', 'User guide', 'Division by zero'),
    'ja': ('設定', 'キャンバス 1', 'スライダー', '計算ノートを共有', '使い方', 'ゼロでは割れません'),
    'ko': ('설정', '캔버스 1', '슬라이더', '계산 노트 공유', '사용 안내', '0으로 나눌 수 없습니다'),
    'es': ('Ajustes', 'Lienzo 1', 'Deslizador', 'Compartir lienzo', 'Guía de uso', 'División por cero'),
}

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=CHROME, headless=True, args=['--no-sandbox'])
    p = b.new_page(viewport={'width': 1260, 'height': 820}, locale='es-ES')
    errors, requests = [], []
    p.on('pageerror', lambda error: errors.append(str(error)))

    def act(action):
        p.locator(f'[data-action="{action}"]:visible').first.click()

    def respond(route):
        requests.append((route.request.headers.get('x-xishu-language'), route.request.post_data_json))
        route.fulfill(status=502, json={'error': 'AI 服务返回错误（502）'})

    def saved():
        return p.evaluate("""async () => {
          const ws = await readSaved();
          const store = XishuStore.create(()=>{},()=>true);
          await store.load(()=>null);
          return [ws, store.revision()];
        }""")

    def check_ui(lang):
        if lang in ('en', 'es', 'ko'):
            text = p.evaluate("""() => {
              const elements = document.querySelectorAll('body *:not(option,select,script)');
              return [...elements].filter(e=>e.getClientRects().length)
                .map(e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join('')
                  + ['aria-label','title','placeholder'].map(a=>e.getAttribute(a)||'').join('')).join(' ')
            }""")
            leftovers = re.findall('[一-鿿]+', text.replace('矽野', ''))
            assert not leftovers, (lang, leftovers)

    p.route('**/api/parse', respond)
    p.goto(URL)
    picker = p.locator('#language')
    expect(picker).to_have_value('zh-CN')
    assert picker.locator('option').evaluate_all('opts=>opts.map(o=>o.value)') == list(labels)
    original = saved()
    for lang, (settings, title, slider, share, help_title, error) in labels.items():
        picker.select_option(lang)
        expect(p.locator('html')).to_have_attribute('lang', lang)
        expect(p.locator('#canvas-title')).to_have_text(title)
        expect(p.locator('[data-action=settings]')).to_have_attribute('aria-label', settings)
        expect(p.locator('[data-action=help]')).to_have_attribute('title', help_title)
        expect(p.locator('.result').first).to_have_text('115.2')
        check_ui(lang)
        p.locator('.num').first.click(button='right')
        expect(p.locator('[data-action=slider]')).to_have_text(slider)
        check_ui(lang)
        p.keyboard.press('Escape')
        for width in [320, 390, 768, 1051, 1260]:
            p.set_viewport_size({'width': width, 'height': 820})
            assert p.evaluate("""()=>[...document.querySelectorAll(
             '.topbar, .top-actions, .language-picker, .sheet-head, .sheet-head-right, .sheet-head .outline'
            )].every(e=>e.getBoundingClientRect().right <= innerWidth+1 && e.scrollWidth <= e.clientWidth+1)"""), (lang, width)
            if width != 320:
                continue
            for action in ('settings', 'help', 'share'):
                act(action)
                if action == 'settings':
                    expect(p.locator('#ai-config')).to_be_enabled()
                    expect(p.locator('.dialog h2')).to_have_text(settings)
                elif action == 'help':
                    expect(p.locator('.help-list .setting-row')).to_have_count(7)
                else:
                    expect(p.locator('.dialog h2')).to_have_text(share)
                check_ui(lang)
                assert p.locator('.dialog').evaluate('e=>e.scrollWidth <= e.clientWidth+1'), (lang, action)
                p.keyboard.press('Escape')
        act('ai-open')
        check_ui(lang)
        p.locator('#ai-text').fill('Lunch 96 + 20%')
        act('ai-send')
        response = p.locator('.ai-assistant:not(.ai-thinking)').last
        expect(response).to_contain_text('502')
        assert requests[-1][0] == lang and requests[-1][1]['canvas']['name'] == title
        expect(p.locator('#ai-text')).to_have_value('Lunch 96 + 20%')
        check_ui(lang)
        act('ai-new')
        act('ai-close')
        assert saved() == original, lang
        print(lang, 'UI, menus, responsive dialogs, AI language, saved workspace and revision passed')

    p.reload()
    expect(picker).to_have_value('es')
    expect(p.locator('#canvas-title')).to_have_text('Lienzo 1')
    act('new-canvas')
    act('rename-canvas')
    p.locator('#canvas-rename-input').fill('设置 {0} / ✎')
    act('confirm-rename-canvas')
    p.locator('#canvas').click(position={'x': 95, 'y': 68})
    p.locator('.expression-input').fill('1/2')
    p.locator('.expression-input').press('Enter')
    expect(p.locator('.result')).to_have_text('0.5')
    p.locator('.num').last.dblclick()
    p.locator('.inline-number').fill('0')
    p.locator('.inline-number').press('Enter')
    expect(p.locator('.result')).to_have_text('Error')
    act('ai-open')
    p.locator('#ai-text').fill('画布 1 / {0}')
    workspace = saved()
    for lang, values in labels.items():
        picker.select_option(lang)
        expect(p.locator('#canvas-title')).to_have_text('设置 {0} / ✎')
        expect(p.locator('#ai-text')).to_have_value('画布 1 / {0}')
        assert values[-1] in p.locator('.result').get_attribute('title'), lang
        assert saved() == workspace, lang
    p.evaluate("localStorage.setItem('xishu-language','unsupported')")
    p.reload()
    expect(picker).to_have_value('zh-CN')
    expect(p.locator('#canvas-title')).to_have_text('设置 {0} / ✎')
    assert not errors, errors
    b.close()
    print('Language reload, unsupported preference, user text, unsent prompt and calculation errors passed')
