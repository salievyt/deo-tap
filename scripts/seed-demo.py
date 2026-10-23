#!/usr/bin/env python3
"""Idempotently publish DEO-owned fictional demos through the managed API.

The runtime service key is accepted only as one JSON line on stdin. It is never
read from arguments, written to disk, printed, or sent beyond the fixed origin.
No network work happens when this module is imported.
"""
import json
from pathlib import Path
import re
import ssl
import sys
import urllib.error
import urllib.parse
import urllib.request

ORIGIN = 'https://deo-tap.active-bee-9765.chatgpt.site'
PREFIX = '/internal/v1/'
ORG_NAME = 'DEO TAP — управляемые примеры'
PAGE_TITLE = 'DEO TAP — вымышленная студия (демо)'
MENU_TITLE = 'DEO TAP — вымышленное кафе (демо)'
MAX_RESPONSE = 1024 * 1024
DISH_IMAGE_KEYS = frozenset({'americano', 'cappuccino', 'cocoa', 'pasta', 'oatmeal', 'cheesecake'})
MENU_IMAGE_MANIFEST = Path(__file__).resolve().parents[1] / 'client' / 'public' / 'images' / 'menu' / 'manifest.json'


class SetupError(Exception):
    pass


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # urllib must never forward Authorization to a redirect destination.
        return None


def read_key():
    terminal = sys.stdin.isatty()
    previous = None
    if terminal:
        import termios
        previous = termios.tcgetattr(sys.stdin.fileno())
        hidden = list(previous)
        hidden[3] &= ~termios.ECHO
        termios.tcsetattr(sys.stdin.fileno(), termios.TCSANOW, hidden)
        print('Ready for managed service JSON on stdin (input is hidden).', file=sys.stderr, flush=True)
    try:
        line = sys.stdin.readline(4097)
    finally:
        if terminal and previous is not None:
            import termios
            termios.tcsetattr(sys.stdin.fileno(), termios.TCSANOW, previous)
    try:
        data = json.loads(line)
        key = data.get('DEO_SERVICE_API_KEY') if isinstance(data, dict) else None
    except (ValueError, TypeError):
        raise SetupError('Ожидается одна JSON-строка с полем DEO_SERVICE_API_KEY.') from None
    if not isinstance(key, str) or not re.fullmatch(r'[A-Za-z0-9_-]{43,256}', key):
        raise SetupError('DEO_SERVICE_API_KEY должен содержать минимум 32 случайных байта в base64url или hex.')
    return key


class ManagedApi:
    def __init__(self, key):
        self.key = key
        context = ssl.create_default_context(cafile='/etc/ssl/cert.pem')
        self.opener = urllib.request.build_opener(
            NoRedirect(), urllib.request.HTTPSHandler(context=context),
        )
        self.requests = 0

    def call(self, path, method='GET', data=None, svg=False):
        if not path.startswith(PREFIX) or '..' in path or '?' in path or '#' in path:
            raise SetupError('Недопустимый путь служебного API.')
        target = ORIGIN + path
        parsed = urllib.parse.urlsplit(target)
        if parsed.scheme != 'https' or parsed.netloc != 'deo-tap.active-bee-9765.chatgpt.site':
            raise SetupError('Служебный ключ разрешён только для фиксированного HTTPS-адреса.')
        body = None if data is None else json.dumps(data, ensure_ascii=False).encode('utf-8')
        request = urllib.request.Request(target, data=body, method=method, headers={
            'Authorization': 'Bearer ' + self.key,
            'User-Agent': 'Mozilla/5.0',
            'Accept': 'image/svg+xml' if svg else 'application/json',
            'Content-Type': 'application/json',
        })
        self.requests += 1
        try:
            with self.opener.open(request, timeout=30) as response:
                raw = response.read(MAX_RESPONSE + 1)
                if len(raw) > MAX_RESPONSE:
                    raise SetupError('Слишком большой ответ служебного API.')
                content_type = response.headers.get('Content-Type', '').lower()
        except urllib.error.HTTPError as error:
            raise SetupError(f'API вернул HTTP {error.code} для {method} {path}; секрет не выведен.') from None
        except (urllib.error.URLError, TimeoutError, OSError):
            raise SetupError(f'Не удалось выполнить {method} {path}; повторный запуск безопасен.') from None
        if svg:
            import xml.etree.ElementTree as ET
            try:
                root = ET.fromstring(raw)
                valid = 'image/svg+xml' in content_type and root.tag.rsplit('}', 1)[-1] == 'svg' and len(raw) > 100 and any(node.tag.rsplit('}', 1)[-1] in {'path', 'rect'} for node in root.iter())
            except ET.ParseError:
                valid = False
            if not valid:
                raise SetupError('API не вернул корректный SVG QR-кода.')
            return True
        if 'application/json' not in content_type:
            raise SetupError('API вернул неожиданный формат ответа вместо JSON.')
        try:
            return json.loads(raw)
        except (ValueError, UnicodeDecodeError):
            raise SetupError('Не удалось прочитать JSON служебного API.') from None


def unique(items, predicate, label):
    if not isinstance(items, list):
        raise SetupError(f'Некорректный список: {label}.')
    matches = [item for item in items if isinstance(item, dict) and predicate(item)]
    if len(matches) > 1:
        raise SetupError(f'Найдено несколько одинаковых демонстрационных объектов: {label}. Требуется проверка.')
    return matches[0] if matches else None


def resource(value, organization_id=None):
    if not isinstance(value, dict) or isinstance(value.get('id'), bool) or not isinstance(value.get('id'), int) or value['id'] <= 0:
        raise SetupError('API вернул некорректный идентификатор объекта.')
    if organization_id is not None and value.get('organization') != organization_id:
        raise SetupError('Объект не принадлежит организации демонстрационных примеров.')
    return value


def public_result(value, route):
    slug = value.get('slug')
    if not isinstance(slug, str) or not re.fullmatch(r'[A-Za-z0-9_-]{10,40}', slug):
        raise SetupError('API вернул некорректный публичный код.')
    if value.get('published') is not True:
        raise SetupError('Демонстрационный объект не опубликован.')
    return {'id': value['id'], 'slug': slug, 'url': f'{ORIGIN}/{route}/{slug}'}


def page_content():
    message = urllib.parse.quote('Здравствуйте! Хочу обсудить запуск DEO TAP для бизнеса.', safe='')
    return {
        'title': PAGE_TITLE,
        'description': 'Вымышленный пример цифровой страницы от DEO TAP. Название студии и её описание созданы только для демонстрации. Это не страница реального клиента.',
        'logo_url': '', 'accent': 'orange',
        'blocks': [
            {'kind': 'text', 'title': 'Как работает страница', 'value': 'Клиент касается NFC-метки или сканирует QR и видит нужные ссылки. Владелец обновляет содержимое страницы в кабинете DEO TAP. Этот пример вымышленный.'},
            {'kind': 'link', 'title': 'Обсудить запуск с DEO TAP', 'value': f'https://wa.me/996990055445?text={message}'},
            {'kind': 'link', 'title': 'Сайт DEO TAP', 'value': ORIGIN + '/'},
        ],
    }


def menu_images():
    """Read only public image URLs; a missing manifest keeps the existing blank fallback."""
    try:
        raw = MENU_IMAGE_MANIFEST.read_bytes()
    except FileNotFoundError:
        return {key: '' for key in DISH_IMAGE_KEYS}
    except OSError:
        raise SetupError('Не удалось прочитать список фотографий меню.') from None
    if len(raw) > 65536:
        raise SetupError('Список фотографий меню слишком большой.')
    try:
        images = json.loads(raw)
    except (ValueError, UnicodeDecodeError):
        raise SetupError('Список фотографий меню должен быть корректным JSON.') from None
    if not isinstance(images, dict) or set(images) != DISH_IMAGE_KEYS:
        raise SetupError('В списке фотографий должны быть ровно шесть ключей: americano, cappuccino, cocoa, pasta, oatmeal, cheesecake.')
    for value in images.values():
        if not isinstance(value, str) or len(value) > 2048 or re.search(r'[\x00-\x20\x7f]', value):
            raise SetupError('Фотография меню должна иметь публичный HTTPS-адрес без пробелов и служебных данных.')
        try:
            parsed = urllib.parse.urlsplit(value)
            decoded_path = urllib.parse.unquote(parsed.path)
            valid = (
                parsed.scheme == 'https' and parsed.netloc == 'tap.deo-core.codes'
                and parsed.username is None and parsed.password is None
                and not parsed.query and not parsed.fragment
                and parsed.path.startswith('/images/menu/')
                and '\\' not in decoded_path
                and not any(part in {'.', '..'} for part in decoded_path.split('/'))
                and re.search(r'\.(?:avif|jpe?g|png|webp)$', parsed.path, re.IGNORECASE)
            )
        except ValueError:
            valid = False
        if not valid:
            raise SetupError('Фотографии должны вести в https://tap.deo-core.codes/images/menu/ без query, fragment, паролей и переходов по каталогам.')
    return images


def item(title, english, price, description, available=True, image_url=''):
    return {'title': title, 'title_kg': '', 'title_en': english, 'description': description, 'description_kg': '', 'description_en': '', 'price': price, 'image_url': image_url, 'available': available}


def menu_content():
    images = menu_images()
    return {
        'title': MENU_TITLE, 'title_kg': '', 'title_en': 'DEO TAP — fictional cafe (demo)',
        'description': 'Демонстрационное меню DEO TAP. Названия и цены вымышлены, фотографии созданы как иллюстрации. Это не действующее меню; блюда не продаются.',
        'description_kg': '',
        'description_en': 'Demonstration menu by DEO TAP. Names and prices are fictional; photographs are illustrations. No food is offered for sale.',
        'categories': [
            {'title': 'Кофе и напитки', 'title_kg': '', 'title_en': 'Coffee and drinks', 'items': [
                item('Американо', 'Americano', '120.00', 'Эспрессо, раскрытый горячей водой.', image_url=images['americano']),
                item('Капучино', 'Cappuccino', '180.00', 'Эспрессо, молоко и нежная молочная пена.', image_url=images['cappuccino']),
                item('Какао', 'Cocoa', '160.00', 'Насыщенный какао на тёплом молоке.', image_url=images['cocoa']),
            ]},
            {'title': 'Кухня и десерты', 'title_kg': '', 'title_en': 'Food and desserts', 'items': [
                item('Паста', 'Pasta', '350.00', 'Паста в сливочном соусе с пармезаном и базиликом.', image_url=images['pasta']),
                item('Овсяная каша', 'Oatmeal', '210.00', 'Овсяная каша с бананом, черникой и мёдом.', image_url=images['oatmeal']),
                item('Чизкейк', 'Cheesecake', '250.00', 'Нежный сливочный чизкейк с ягодным акцентом.', available=False, image_url=images['cheesecake']),
            ]},
        ],
    }


def seed(api):
    # Validate a present image manifest before making any API calls or changes.
    menu_draft = menu_content()
    org = unique(api.call(PREFIX + 'organizations'), lambda value: value.get('name') == ORG_NAME, ORG_NAME)
    if org is None:
        org = api.call(PREFIX + 'organizations', 'POST', {'name': ORG_NAME})
    org = resource(org)
    org_id = org['id']
    results = {}
    qr_checks = {}
    menu_checks = {}
    for kind, title, content, public_route in [
        ('pages', PAGE_TITLE, page_content(), 'p'),
        ('menus', MENU_TITLE, menu_draft, 'm'),
    ]:
        existing = unique(api.call(PREFIX + kind), lambda value: value.get('organization') == org_id and value.get('title') == title, title)
        if existing is None:
            existing = api.call(PREFIX + kind, 'POST', {'organization': org_id, **content})
        existing = resource(existing, org_id)
        path = f'{PREFIX}{kind}/{existing["id"]}'
        updated = resource(api.call(path, 'PATCH', content), org_id)
        published = resource(api.call(path + '/publish', 'POST'), org_id)
        if updated['id'] != published['id'] or existing.get('slug') != published.get('slug'):
            raise SetupError('Идентификатор или постоянная ссылка изменились при публикации.')
        if published.get('title') != title:
            raise SetupError('Название опубликованного примера не совпадает с заданным.')
        if kind == 'pages' and (not isinstance(published.get('blocks'), list) or len(published['blocks']) != 3):
            raise SetupError('Опубликованная демонстрационная страница должна содержать три блока.')
        if kind == 'menus':
            categories = published.get('categories')
            if not isinstance(categories, list) or any(not isinstance(category, dict) or not isinstance(category.get('items'), list) for category in categories):
                raise SetupError('API вернул некорректные категории демонстрационного меню.')
            items = [position for category in categories for position in category['items']]
            menu_checks = {'menu_categories': len(categories), 'menu_items': len(items), 'menu_unavailable_items': sum(position.get('available') is False for position in items)}
            if menu_checks != {'menu_categories': 2, 'menu_items': 6, 'menu_unavailable_items': 1}:
                raise SetupError('Опубликованное меню не соответствует составу демонстрации.')
        label = 'page' if kind == 'pages' else 'menu'
        results[label] = public_result(published, public_route)
        qr_checks[label + '_qr_svg'] = api.call(path + '/qr', svg=True)
    return {'org_id': org_id, **results, 'checks': {
        'page_published': True, 'menu_published': True, **qr_checks,
        **menu_checks,
        'public_http_checked': False, 'api_requests': api.requests,
    }}


def main():
    try:
        key = read_key()
        result = seed(ManagedApi(key))
    except SetupError as error:
        print(str(error), file=sys.stderr)
        return 1
    except Exception:
        # Never print request objects or tracebacks containing authentication headers.
        print('Подготовка примеров не завершена. Повторный запуск безопасен; ключ не выведен.', file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False), flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
