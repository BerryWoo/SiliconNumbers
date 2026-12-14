from browser import CHROME, URL
from collections import deque
import json

from playwright.sync_api import expect, sync_playwright


with sync_playwright() as p:
    browser = p.chromium.launch(
        executable_path=CHROME,
        headless=True, args=['--no-sandbox'],
    )
    page = browser.new_page(viewport={'width':1280,'height':900})
    requests, tests, model_pulls, saves, errors = [], [], [], [], []
    responses = deque()
    page.on('pageerror', lambda error: errors.append(str(error)))
    config = {
        'configured':True, 'api_endpoint':'https://api.deepseek.com', 'model':'deepseek-flash',
        'reasoning_effort':'none', 'model_efforts':None,
        'reasoning_profiles':[{'pattern':'^deepseek-flash$', 'levels':['none','low','high','max']}],
        'effort_levels':['none','minimal','low','medium','high','xhigh','max'],
    }
    models = [
        {'id':'custom/chat','name':'聊天模型','efforts':[]},
        {'id':'custom/calc','name':'推理模型','efforts':['low','high']},
    ]

    def fulfill(route, data, status=200, headers=None):
        route.fulfill(status=status, content_type='application/json',
                      headers=headers, body=json.dumps(data, ensure_ascii=False))

    def parse(route):
        requests.append(route.request.post_data_json)
        status, data = responses.popleft() if responses else (200, {'status':'answer','text':'收到'})
        fulfill(route, data, status, {'X-AI-Config-Revision':'test-revision'})

    def connection(route):
        tests.append(route.request.post_data_json)
        fulfill(route, {'ok':True,'model':tests[-1]['model']})

    def list_models(route):
        model_pulls.append(route.request.post_data_json)
        fulfill(route, {'models':models})

    def settings(route):
        if route.request.method == 'POST':
            saves.append(route.request.post_data_json)
            config.update({key:value for key,value in saves[-1].items() if key!='api_key'})
        fulfill(route, config)

    page.route('**/api/settings', settings)
    page.route('**/api/models', list_models)
    page.route('**/api/parse', parse)
    page.route('**/api/test', connection)
    page.goto(URL)
    page.locator('[data-action="ai-open"]').click()
    field = page.locator('#ai-text')
    status = page.locator('#ai-key-status')
    effort = page.locator('#ai-effort')
    open_settings = page.locator('[data-action="settings"]')
    close_settings = page.locator('[data-action="close"]')

    open_settings.click()
    expect(status).to_have_text('已配置 · deepseek-flash')
    expect(page.locator('#ai-endpoint')).to_have_value('https://api.deepseek.com')
    expect(page.locator('#ai-key')).to_have_value('')
    expect(effort).to_have_value('none')
    assert not page.locator('#ai-enter-send').is_checked()
    page.locator('#ai-test-config').click()
    expect(status).to_have_text('连接成功 · deepseek-flash')
    assert 'api_key' not in tests[-1]

    endpoint = 'https://example.test/v1/responses'
    page.locator('#ai-endpoint').fill(endpoint)
    page.locator('#ai-key').fill('custom-api-key')
    page.locator('#ai-pull-models').click()
    expect(status).to_have_text('已获取 2 个模型')
    assert model_pulls[-1] == {'api_endpoint':endpoint, 'api_key':'custom-api-key'}
    page.locator('#ai-model-list').select_option('custom/chat')
    expect(effort).to_be_hidden()
    page.locator('#ai-model-list').select_option('custom/calc')
    expect(page.locator('#ai-model')).to_have_value('custom/calc')
    assert effort.locator('option').evaluate_all("(options) => options.map(option => option.value)") == ['', 'low', 'high']
    effort.select_option('high')
    page.locator('#ai-test-config').click()
    expect(status).to_have_text('连接成功 · custom/calc')
    assert tests[-1]['reasoning_effort'] == 'high'
    page.locator('#ai-save-config').click()
    expect(status).to_have_text('已保存 · custom/calc')
    assert saves[-1] == {**model_pulls[-1], 'model':'custom/calc', 'reasoning_effort':'high', 'model_efforts':['low','high']}
    expect(page.locator('#ai-key')).to_have_value('')
    close_settings.click()
    open_settings.click()
    expect(effort).to_have_value('high')
    page.locator('#ai-model').fill('manual/model')
    expect(effort).to_be_hidden()
    page.locator('#ai-effort-manual').click()
    effort.select_option('medium')
    expect(effort).to_have_value('medium')
    close_settings.click()

    field.fill('第一行')
    field.press('Enter')
    field.type('第二行')
    assert field.input_value()=='第一行\n第二行' and not requests
    field.press('Control+Enter')
    replies = page.locator('.ai-assistant:not(.ai-thinking)')
    expect(replies).to_have_count(1)
    assert requests[-1]['messages'][-1]['content']=='第一行\n第二行'
    open_settings.click()
    page.locator('#ai-enter-send').check()
    close_settings.click()
    expect(page.locator('#ai-key-hint')).to_contain_text('Enter 发送')
    field.fill('A')
    field.press('Control+Enter')
    field.type('B')
    field.press('Shift+Enter')
    field.type('C')
    assert field.input_value()=='A\nB\nC' and len(requests)==1
    field.evaluate("e=>e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,isComposing:true}))")
    assert len(requests)==1 and field.input_value()=='A\nB\nC'
    field.press('Enter')
    expect(replies).to_have_count(2)
    assert requests[-1]['messages'][-1]['content']=='A\nB\nC'

    read_error = (502, {'code':'AI_READ_ERROR','error':'算式读取错误'})
    bad_reference = (200, {'status':'ready','rows':[{'id':'p','tokens':[{'type':'ref','source':'missing'}]}]})
    responses.extend([read_error, bad_reference, (200, {'status':'answer','text':'已恢复'})])
    field.fill('重试后恢复')
    field.press('Enter')
    expect(replies).to_have_count(3)
    expect(replies.last).to_contain_text('已恢复')
    assert len(requests)==5 and not responses
    assert requests[-3].get('retry') is None
    assert all(attempt['retry'] and attempt['config_revision']=='test-revision' for attempt in requests[-2:])
    assert all(attempt['messages']==requests[-3]['messages'] and attempt['canvas']==requests[-3]['canvas'] for attempt in requests[-2:])
    assert page.get_by_text('算式读取错误', exact=True).count()==0

    responses.extend([read_error]*3)
    field.fill('持续读取错误')
    field.press('Enter')
    expect(replies).to_have_count(4)
    expect(replies.last).to_contain_text('算式读取错误')
    assert len(requests)==8 and not responses
    expect(field).to_have_value('持续读取错误')
    responses.append((502, {'error':'密钥无效'}))
    field.fill('鉴权失败')
    field.press('Enter')
    expect(replies).to_have_count(5)
    assert len(requests)==9 and not responses

    page.reload()
    open_settings.click()
    expect(page.locator('#ai-enter-send')).to_be_checked()
    close_settings.click()
    page.locator('[data-action="new-canvas"]').click()
    open_settings.click()
    expect(page.locator('#ai-enter-send')).to_be_checked()
    page.locator('#ai-enter-send').uncheck()
    close_settings.click()
    page.reload()
    page.set_viewport_size({'width':390,'height':844})
    open_settings.click()
    expect(page.locator('#ai-enter-send')).not_to_be_checked()
    expect(effort).to_have_value('high')
    assert page.locator('.dialog').evaluate('(el) => el.scrollWidth <= el.clientWidth + 1')
    assert not errors, errors
    print('AI settings, provider model choices, saved reasoning, silent retries, keyboard modes and mobile passed')
    browser.close()
