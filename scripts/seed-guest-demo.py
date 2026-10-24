#!/usr/bin/env python3
"""Create/update one separate fictional guest-information DRAFT, never publish.

Accepts the existing managed-service key only through hidden stdin, using the
fixed-origin client in seed-demo.py. Importing this module performs no requests.
The existing studio page and /demo/page route are not modified.
"""
import importlib.util
import json
from pathlib import Path
import re
import sys
import urllib.parse


_helper_spec = importlib.util.spec_from_file_location(
    'deo_existing_demo_helpers', Path(__file__).with_name('seed-demo.py'),
)
if _helper_spec is None or _helper_spec.loader is None:
    raise RuntimeError('Existing managed API helper is unavailable.')
_helpers = importlib.util.module_from_spec(_helper_spec)
_helper_spec.loader.exec_module(_helpers)

SetupError = _helpers.SetupError
PREFIX = _helpers.PREFIX
ORG_NAME = _helpers.ORG_NAME
PAGE_TITLE = 'DEO TAP — вымышленный гостевой дом (демо)'
PUBLIC_ORIGIN = 'https://tap.deo-core.codes'


def page_content():
    """Neutral sample content; no real property, booking, address or password."""
    message = urllib.parse.quote(
        'Здравствуйте! Хочу обсудить настройку цифровой страницы гостя с DEO TAP.',
        safe='',
    )
    map_query = urllib.parse.quote('центр Оша, Кыргызстан', safe='')
    return {
        'title': PAGE_TITLE,
        'description': (
            'Демонстрационная страница вымышленного гостевого дома DEO TAP. '
            'Время заезда, завтрака и сведения о Wi-Fi приведены только как '
            'образцы. Это не реальный отель, не клиент DEO TAP и не предложение '
            'бронирования. Размещение здесь не продаётся.'
        ),
        'logo_url': '',
        'accent': 'forest',
        'blocks': [
            {
                'kind': 'text',
                'title': 'Заезд и выезд · пример',
                'value': (
                    'Иллюстративное расписание: заезд после 14:00, выезд до 12:00. '
                    'Эти часы вымышлены. На странице реального объекта будут '
                    'только условия, подтверждённые его владельцем.'
                ),
            },
            {
                'kind': 'text',
                'title': 'Завтрак · пример',
                'value': (
                    'Иллюстративное расписание: 07:30–10:00. Здесь можно показать '
                    'время, место и условия завтрака для гостей. Это образец '
                    'наполнения, а не действующее предложение питания.'
                ),
            },
            {
                'kind': 'text',
                'title': 'Wi-Fi · учебный пример',
                'value': (
                    'Название сети в примере: DEMO_ONLY — вымышленная сеть. '
                    'Настоящий пароль здесь не указан; подключение невозможно. '
                    'На рабочей странице можно разместить инструкцию о том, '
                    'где гость получает доступ к Wi-Fi.'
                ),
            },
            {
                'kind': 'text',
                'title': 'Что показывают кнопки ниже',
                'value': (
                    'Карта открывает поиск центра Оша, а не адрес гостевого дома. '
                    'WhatsApp ведёт в DEO TAP по вопросу настройки такой страницы, '
                    'а не на ресепшен. Все сведения о проживании выше — демонстрация.'
                ),
            },
            {
                'kind': 'link',
                'title': 'Демо-карта: центр Оша · не адрес объекта',
                'value': f'https://www.google.com/maps/search/?api=1&query={map_query}',
            },
            {
                'kind': 'link',
                'title': 'DEO TAP · обсудить настройку в WhatsApp',
                'value': f'https://wa.me/996990055445?text={message}',
            },
            {
                'kind': 'link',
                'title': 'DEO TAP · сайт и условия цифрового пилота',
                'value': PUBLIC_ORIGIN + '/#pilot',
            },
        ],
    }


def validate_content(content):
    if content.get('title') != PAGE_TITLE or not 1 <= len(content.get('blocks', [])) <= 8:
        raise SetupError('Гостевой пример должен иметь отдельное название и не более восьми блоков.')
    for block in content['blocks']:
        if block.get('kind') not in {'text', 'link'} or not block.get('title') or not block.get('value'):
            raise SetupError('Некорректный блок демонстрационной страницы.')
        if block['kind'] == 'link':
            url = urllib.parse.urlsplit(block['value'])
            if url.scheme != 'https' or url.netloc not in {
                'www.google.com', 'wa.me', 'tap.deo-core.codes',
            } or url.username or url.password:
                raise SetupError('Неожиданная ссылка в гостевом примере.')
    return content


def draft_result(value, organization_id):
    value = _helpers.resource(value, organization_id)
    if value.get('published') is not False:
        raise SetupError('Пример должен оставаться неопубликованным; публикация выполняется отдельно.')
    slug = value.get('slug')
    if not isinstance(slug, str) or not re.fullmatch(r'[A-Za-z0-9_-]{10,40}', slug):
        raise SetupError('API вернул некорректный код черновика.')
    return {
        'id': value['id'],
        'slug': slug,
        'published': False,
        'public_url_after_root_publish': f'{PUBLIC_ORIGIN}/p/{slug}',
        'publish_api_path_for_root': f'{PREFIX}pages/{value["id"]}/publish',
    }


def seed_guest(api):
    content = validate_content(page_content())
    session = api.call(PREFIX + 'session')
    if not isinstance(session, dict) or session.get('principal') != 'deo-managed-service':
        raise SetupError('Нужен существующий служебный канал DEO TAP.')
    org = _helpers.unique(
        api.call(PREFIX + 'organizations'),
        lambda value: value.get('name') == ORG_NAME,
        ORG_NAME,
    )
    if org is None:
        org = api.call(PREFIX + 'organizations', 'POST', {'name': ORG_NAME})
    org = _helpers.resource(org)
    org_id = org['id']
    page = _helpers.unique(
        api.call(PREFIX + 'pages'),
        lambda value: value.get('organization') == org_id and value.get('title') == PAGE_TITLE,
        PAGE_TITLE,
    )
    if page is None:
        page = api.call(PREFIX + 'pages', 'POST', {'organization': org_id, **content})
    page = _helpers.resource(page, org_id)
    # Refuse to alter any already-published example, including its private draft.
    draft_result(page, org_id)
    if any(page.get(field) != value for field, value in content.items()):
        original_id, original_slug = page['id'], page['slug']
        page = api.call(f'{PREFIX}pages/{page["id"]}', 'PATCH', content)
        if page.get('id') != original_id or page.get('slug') != original_slug:
            raise SetupError('Идентификатор или ссылка черновика изменились.')
    result = draft_result(page, org_id)
    if any(page.get(field) != value for field, value in content.items()):
        raise SetupError('Содержимое черновика не совпало с заданным примером.')
    return {
        'org_id': org_id,
        'page': result,
        'checks': {
            'draft_verified': True,
            'block_count': len(content['blocks']),
            'published': False,
            'publish_requests': 0,
            'existing_studio_demo_changed': False,
            'public_http_checked': False,
            'api_requests': api.requests,
        },
    }


def main():
    # Never accept a key, key-file path or origin override through arguments.
    if len(sys.argv) != 1:
        print('Аргументы не принимаются. Служебный ключ передаётся только через stdin.', file=sys.stderr)
        return 2
    try:
        validate_content(page_content())
        key = _helpers.read_key()
        result = seed_guest(_helpers.ManagedApi(key))
    except SetupError as error:
        print(str(error), file=sys.stderr)
        return 1
    except Exception:
        print('Черновик не подготовлен. Ключ и заголовки не выведены; проверьте сохранённый результат перед повтором.', file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False), flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
