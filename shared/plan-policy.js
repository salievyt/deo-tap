export const FEATURES = {pages:'Страницы: создание и редактирование',menus:'Меню: создание и редактирование',stores:'Магазины: создание и редактирование',publishing:'Публикация',public_access:'Публичные страницы и NFC-переходы',uploads:'Загрузка фотографий',analytics:'Статистика просмотров',team:'Управление участниками',tags:'Управление NFC-метками',qr:'Скачивание QR'};
export const LIMITS = {organizations:'Организаций на аккаунт',pages:'Страниц на организацию',menus:'Меню на организацию',stores:'Магазинов на организацию',tags:'Меток на организацию'};
export const DEFAULT_LIMITS = {organizations:10,pages:50,menus:50,stores:50,tags:300};
export const DEFAULT_FEATURES = Object.fromEntries(Object.keys(FEATURES).map(key=>[key,true]));
