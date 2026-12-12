// ==========================================
// 1. КОНСТАНТЫ И НАСТРОЙКИ
// ==========================================
const API_KEY = 'AIzaSyB20VY7WRY-Bkq66mH5wau-tWOWEgYtv1E';   
const SPREADSHEET_ID = '1LsjCmsElzfQr2kJWn5JBeKVTh66bR7zxIOGZgqoFCAY';

const firebaseConfig = {
    apiKey: "AIzaSyALDtFd_N2A90Mtt8zyxT2rhRTvjd5-A3Y",
    authDomain: "schedule-btt-b6a8e.firebaseapp.com",
    projectId: "schedule-btt-b6a8e",
    storageBucket: "schedule-btt-b6a8e.appspot.com",
    messagingSenderId: "169812499308",
    appId: "1:169812499308:android:eb1069f3fd6bc25d68b149"
};

// VAPID ключ, который ты сгенерировал в Firebase (Web Push certificates)
const VAPID_KEY = "BCFzAmJAHnWH7p4njWjtXGjahYVjIN6jNRAy2W_qLrvCFTSrTjl3K2yA4HprtNhbSUQnoLg16zXnqIO1P4v-Nz4";

// URL твоего Google Apps Script (тот, что заканчивается на /exec)
const APPS_SCRIPT_URL = "https://script.google.com/macros/s/AKfycbykyej-GbO-l7P3KNUltA61HSZPzd6GU2xlnn5P4aa11oUyudIiu_GcYocK4M71iCAbSw/exec";

// Инициализация Firebase
if (!firebase.apps.length) {
    firebase.initializeApp(firebaseConfig);
}
const messaging = firebase.messaging();

// ==========================================
// 2. ПЕРЕМЕННЫЕ СОСТОЯНИЯ
// ==========================================
let currentDate = new Date();
let currentType = '';
let currentName = '';
let cachedData = null; 
let allGroups = [];
let allTeachers = [];
let currentScreenId = 'screen-main';
let lastScreen = 'screen-main';

// ==========================================
// 3. УТИЛИТЫ
// ==========================================
function normalizeCell(str) {
    return String(str === undefined || str === null ? '' : str)
        .replace(/[\u00A0\u2007\u202F]/g, ' ')
        .replace(/[\u2010\u2011\u2012\u2013\u2014\u2212]/g, '-')
        .replace(/\s+/g, ' ')
        .trim();
}

function escapeHtml(str) {
    return String(str === undefined || str === null ? '' : str)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ==========================================
// 4. ИЗБРАННОЕ
// ==========================================
function getFavorites() {
    try {
        const raw = localStorage.getItem('btt_favorites');
        return raw ? JSON.parse(raw) : [];
    } catch (e) { return []; }
}

function saveFavorites(favs) {
    try {
        localStorage.setItem('btt_favorites', JSON.stringify(favs));
    } catch (e) {}
    subscribeToPushNotifications(); 
}

function isFavorite(type, name) {
    return getFavorites().some(f => f.type === type && f.name === name);
}

function toggleFavoriteForCurrent() {
    if (!currentType || !currentName) return;
    let favs = getFavorites();
    const index = favs.findIndex(f => f.type === currentType && f.name === currentName);
    
    if (index > -1) {
        favs.splice(index, 1);
    } else {
        favs.push({ type: currentType, name: currentName });
    }
    saveFavorites(favs);
    updateFavoriteUI();
    updateSettingsUI();
}

function updateFavoriteUI() {
    const btn = document.getElementById('favorite-btn');
    if (!btn) return;
    const fav = isFavorite(currentType, currentName);
    btn.textContent = fav ? '⭐' : '☆';
}

// ==========================================
// 5. ТЕМА И СОСТОЯНИЕ
// ==========================================
function getTheme() {
    try { return localStorage.getItem('btt_theme') || 'light'; }
    catch (e) { return 'light'; }
}
function setTheme(theme) {
    try { localStorage.setItem('btt_theme', theme); } catch (e) {}
    applyTheme(theme);
    updateSettingsUI();
}
function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
}
function applySavedTheme() {
    applyTheme(getTheme());
}

function saveState() {
    try {
        localStorage.setItem('btt_state', JSON.stringify({
            type: currentType, name: currentName,
            date: currentDate.getTime(), screen: currentScreenId
        }));
    } catch (e) {}
}
function restoreState() {
    try {
        const raw = localStorage.getItem('btt_state');
        if (!raw) return;
        const st = JSON.parse(raw);
        if (st) {
            if (st.type && st.name) { currentType = st.type; currentName = st.name; }
            if (typeof st.date === 'number') currentDate = new Date(st.date);
            if (typeof st.screen === 'string') lastScreen = st.screen;
        }
    } catch (e) {}
}

// ==========================================
// 6. УВЕДОМЛЕНИЯ (FIREBASE)
// ==========================================
function getNotificationsEnabled() {
    try { return localStorage.getItem('btt_notifications') === 'on'; }
    catch (e) { return false; }
}

async function toggleNotifications() {
    const enabled = !getNotificationsEnabled();
    
    if (enabled) {
        try {
            const permission = await Notification.requestPermission();
            if (permission === 'granted') {
                localStorage.setItem('btt_notifications', 'on');
                await subscribeToPushNotifications();
            } else {
                alert('Разрешение на уведомления заблокировано. Включите его в настройках браузера.');
                localStorage.setItem('btt_notifications', 'off');
            }
        } catch (e) {
            console.error('Ошибка подписки:', e);
            localStorage.setItem('btt_notifications', 'off');
        }
    } else {
        localStorage.setItem('btt_notifications', 'off');
    }
    updateSettingsUI();
}

async function subscribeToPushNotifications() {
    if (!getNotificationsEnabled()) return;
    try {
        // Ждем, пока Firebase будет готов
        await navigator.serviceWorker.ready;

        const token = await messaging.getToken({ vapidKey: VAPID_KEY });
        if (token) {
            console.log('FCM Token:', token);
            const favs = getFavorites();
            const targets = favs.length > 0 ? favs.map(f => f.name) : (currentName ? [currentName] : []);
            
            fetch(APPS_SCRIPT_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'register', token: token, groups: targets })
            }).catch(e => console.error('Ошибка отправки токена:', e));
        }
    } catch (e) {
        console.error('Ошибка получения токена FCM:', e);
    }
}

// ==========================================
// 7. НАВИГАЦИЯ И UI
// ==========================================
function updateSettingsUI() {
    const toggle = document.getElementById('theme-toggle');
    if (toggle) toggle.checked = getTheme() === 'dark';

    const notifToggle = document.getElementById('notif-toggle');
    if (notifToggle) notifToggle.checked = getNotificationsEnabled();

    const list = document.getElementById('favorites-list');
    if (list) {
        const favs = getFavorites();
        if (favs.length > 0) {
            list.innerHTML = favs.map((fav, i) => `
                <li style="display: flex; justify-content: space-between; align-items: center; padding: 12px 16px;">
                    <span onclick="openSchedule('${fav.type}', '${escapeHtml(fav.name)}')" style="flex: 1; cursor: pointer; display: flex; align-items: center;">
                        ⭐ ${escapeHtml(fav.name)}
                    </span>
                    <button class="btn-remove" onclick="event.preventDefault(); event.stopPropagation(); removeFavorite(${i});">✕</button>
                </li>
            `).join('');
        } else {
            list.innerHTML = '<li class="empty">Нет избранного. Откройте расписание и нажмите ☆</li>';
        }
    }
}

function removeFavorite(index) {
    let favs = getFavorites();
    if (index >= 0 && index < favs.length) {
        favs.splice(index, 1); 
        saveFavorites(favs);
        updateSettingsUI(); 
        updateFavoriteUI(); 
    }
}

function showSettingsScreen() {
    showScreen('screen-settings');
    updateSettingsUI();
}

function showScreen(id) {
    document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
    const targetScreen = document.getElementById(id);
    if (targetScreen) targetScreen.classList.add('active');
    
    currentScreenId = id;
    lastScreen = id;
    saveState();
    
    const nav = document.getElementById('bottom-nav');
    if (nav) nav.style.display = 'flex';

    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => item.classList.remove('active'));
    if (id === 'screen-main' && navItems.item(0)) navItems.item(0).classList.add('active');
    if (id === 'screen-schedule' && navItems.item(1)) navItems.item(1).classList.add('active');
    if (id === 'screen-settings' && navItems.item(2)) navItems.item(2).classList.add('active');
    
    if (id === 'screen-groups' && allGroups.length === 0) loadGroups();
    if (id === 'screen-teachers' && allTeachers.length === 0) loadTeachers();
    if (id === 'screen-settings') updateSettingsUI();
}

// ... (ДАЛЬШЕ ВСТАВЬ ОСТАЛЬНОЙ КОД: fetchSheet, loadStats, loadGroups, loadTeachers, 
// openSchedule, goToLastSchedule, filterList, goBack, getMonday, updateWeekUI, 
// selectDay, changeWeek, getTimeForPair, loadSchedule, showLoader, updateData, 
// initPullToRefresh, логика PWA install)

// ==========================================
// 8. ЗАПУСК ПРИЛОЖЕНИЯ
// ==========================================
window.onload = () => {
    console.log("Приложение запущено!");
    
    const options = { weekday: 'long', day: 'numeric', month: 'long' };
    const mainDateEl = document.getElementById('current-date-main');
    if (mainDateEl) {
        mainDateEl.innerText = currentDate.toLocaleDateString('ru-RU', options);
    }
    
    loadStats(); 
    updateWeekUI();
    restoreState();
    applySavedTheme();
    updateSettingsUI();
    
    const screenToOpen = (lastScreen && document.getElementById(lastScreen)) ? lastScreen : 'screen-main';
    
    if (screenToOpen === 'screen-schedule' && currentType && currentName) {
        document.getElementById('schedule-type').innerText = currentType === 'group' ? 'Группа' : 'Преподаватель';
        document.getElementById('schedule-name').innerText = currentName;
        updateFavoriteUI();
        updateWeekUI();
        showScreen('screen-schedule');
        loadSchedule();
    } else if (screenToOpen === 'screen-groups') {
        showScreen('screen-groups');
    } else if (screenToOpen === 'screen-teachers') {
        showScreen('screen-teachers');
    } else if (screenToOpen === 'screen-settings') {
        showScreen('screen-settings');
    } else {
        showScreen('screen-main');
    }
};