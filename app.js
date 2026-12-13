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
const RANGE_GROUPS = "'Расписание'!E7:E";
const RANGE_TEACHER_LAST = "'Расписание'!I7:I";
const RANGE_TEACHER_FIRST = "'Расписание'!J7:J";
const RANGE_TEACHER_MIDDLE = "'Расписание'!K7:K";
const RANGE_SCHEDULE = "'Расписание'!A8:K"; 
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
    console.log("Кнопка нажата! Переключаем уведомления...");
    
    const enabled = !getNotificationsEnabled();
    
    if (enabled) {
        try {
            console.log("Запрашиваем разрешение у браузера...");
            const permission = await Notification.requestPermission();
            console.log("Разрешение получено:", permission); // <-- Покажет, разрешил ли браузер

            if (permission === 'granted') {
                localStorage.setItem('btt_notifications', 'on');
                console.log("Разрешение есть, идем дальше...");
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
    console.log("=== СТАРТ subscribeToPushNotifications ===");
    
    if (!getNotificationsEnabled()) return;
    
    try {
        // ⚠️ 1. ВРУЧНУЮ РЕГИСТРИРУЕМ SERVICE WORKER ДЛЯ FIREBASE
        console.log("1. Регистрируем Service Worker...");
        
        // Формируем правильный путь: текущая папка + имя файла
        const swUrl = new URL('./firebase-messaging-sw.js', window.location.href).href; 
        console.log("Путь к файлу:", swUrl);

        const registration = await navigator.serviceWorker.register(swUrl);
        console.log("Service Worker зарегистрирован:", registration);

        // 2. Ждем, пока он активируется
        await navigator.serviceWorker.ready;
        console.log("2. Service Worker готов!");

        // 3. Получаем токен
        console.log("3. Запрашиваем токен у Firebase...");
        const token = await messaging.getToken({ 
            vapidKey: VAPID_KEY,
            serviceWorkerRegistration: registration // <-- Передаем ему наш воркер
        });
        
        console.log("4. ТОКЕН ПОЛУЧЕН:", token);
        
        if (token) {
            const favs = getFavorites();
            const targets = favs.length > 0 ? favs.map(f => f.name) : (currentName ? [currentName] : []);
            
            // Отправляем на сервер (используем text/plain для обхода CORS)
            fetch(APPS_SCRIPT_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                body: JSON.stringify({ action: 'register', token: token, groups: targets })
            })
            .then(response => {
                if (response.ok) console.log("5. Токен отправлен в Apps Script");
                else console.error("Ошибка сервера:", response.status);
            })
            .catch(e => console.error('Ошибка отправки токена:', e));
        }
    } catch (e) {
        console.error('❌ ОШИБКА получения токена FCM:', e);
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

async function fetchSheet(range) {
    const cacheKey = 'btt_cache_' + range;
    try {
        const url = `https://sheets.googleapis.com/v4/spreadsheets/${SPREADSHEET_ID}/values/${encodeURIComponent(range)}?key=${API_KEY}`;

        const response = await fetch(url);
        if (!response.ok) throw new Error('Ошибка сети: ' + response.status);
        
        const data = await response.json();
        const values = (data.values || []).map(row => 
            row.map(cell => (cell === undefined || cell === null) ? "" : cell)
        );
        
        localStorage.setItem(cacheKey, JSON.stringify(values));
        return values;

    } catch (error) {
        console.warn("Нет интернета, загружаем из кэша...", error);
        const cached = localStorage.getItem(cacheKey);
        if (cached) {
            return JSON.parse(cached);
        } else {
            throw new Error('Нет интернета и нет сохраненных данных');
        }
    }
}

async function loadStats() {
    try {
        showLoader(true);
        const groupsData = await fetchSheet(RANGE_GROUPS);
        const last = await fetchSheet(RANGE_TEACHER_LAST);
        const first = await fetchSheet(RANGE_TEACHER_FIRST);
        const middle = await fetchSheet(RANGE_TEACHER_MIDDLE);

        const uniqueGroups = new Set(groupsData.map(r => r.at(0)).filter(g => g && g.length > 2 && g !== '- -'));
        document.getElementById('stats-groups').innerText = uniqueGroups.size;

        const uniqueTeachers = new Set();
        for (let i = 0; i < last.length; i++) {
            let l = last.at(i) ? last.at(i).at(0) : '';
            let f = first.at(i) ? first.at(i).at(0) : '';
            let m = middle.at(i) ? middle.at(i).at(0) : '';
            let full = (l + ' ' + f + ' ' + m).replace(/\s+/g, ' ').trim();
            if (full && full !== '- - -') uniqueTeachers.add(full);
        }
        document.getElementById('stats-teachers').innerText = uniqueTeachers.size;
        
        let now = new Date();
        let dateStr = now.toLocaleDateString('ru-RU') + ' ' + now.toLocaleTimeString('ru-RU');
        document.getElementById('last-update').innerText = 'Последнее обновление: ' + dateStr;

    } catch (e) { 
        console.error(e); 
        document.getElementById('stats-groups').innerText = '?';
        document.getElementById('stats-teachers').innerText = '?';
    } finally {
        showLoader(false);
    }
}

async function loadGroups() {
    showLoader(true);
    try {
        const data = await fetchSheet(RANGE_GROUPS);
        const uniqueGroups = new Set();
        data.forEach(row => {
            let g = row.at(0) ? row.at(0).trim() : "";
            let cleanCheck = g.replace(/[\s\-—_.,]+/g, '');
            if (cleanCheck !== '' && !g.includes('undefined')) uniqueGroups.add(g);
        });
        allGroups = Array.from(uniqueGroups).sort();
        document.getElementById('group-list').innerHTML = allGroups.map(g =>
        `<div class="grid-item" onclick="openSchedule('group', '${escapeHtml(g)}')">${escapeHtml(g)}</div>`
        ).join('');
    } catch (e) {
        alert('Ошибка загрузки данных');
    }
    showLoader(false);
}

async function loadTeachers() {
    showLoader(true);
    try {
        const last = await fetchSheet(RANGE_TEACHER_LAST);
        const first = await fetchSheet(RANGE_TEACHER_FIRST);
        const middle = await fetchSheet(RANGE_TEACHER_MIDDLE);
        const uniqueTeachers = new Set();
        for (let i = 0; i < last.length; i++) {
            let l = last.at(i) ? last.at(i).at(0) : "";
            let f = first.at(i) ? first.at(i).at(0) : "";
            let m = middle.at(i) ? middle.at(i).at(0) : "";
            let full = (l + ' ' + f + ' ' + m).replace(/\s+/g, ' ').trim();
            let cleanCheck = full.replace(/[\s-—_.,]+/g, '');
            if (cleanCheck !== '' && !full.includes('undefined') && full !== '- - -') {
                uniqueTeachers.add(full);
            }
        }
        allTeachers = Array.from(uniqueTeachers).sort();
        document.getElementById('teacher-list').innerHTML = allTeachers.map(t =>
        `<li onclick="openSchedule('teacher', '${escapeHtml(t)}')">${escapeHtml(t)}</li>`
        ).join('');
    } catch (e) {
        alert('Ошибка загрузки данных');
    }
    showLoader(false);
}

function openSchedule(type, name, keepDate = false) {
    currentType = type;
    currentName = normalizeCell(name);
    document.getElementById('schedule-type').innerText = type === 'group' ? 'Группа' : 'Преподаватель';
    document.getElementById('schedule-name').innerText = name;
    if (!keepDate) currentDate = new Date();
    saveState();
    updateFavoriteUI();
    updateWeekUI();
    subscribeToPushNotifications();
    showScreen('screen-schedule');
    loadSchedule();
}

function goToLastSchedule() {
    if (currentName === '') {
        showScreen('screen-groups');
    } else {
        document.getElementById('schedule-type').innerText = currentType === 'group' ? 'Группа' : 'Преподаватель';
        document.getElementById('schedule-name').innerText = currentName;
        updateFavoriteUI();
        showScreen('screen-schedule');
        loadSchedule();
    }
}

function filterList(listId, query) {
    const parent = document.getElementById(listId);
    const items = parent.children;
    query = query.toLowerCase();
    for (let item of items) {
        item.style.display = item.innerText.toLowerCase().includes(query) ? '' : 'none';
    }
}

function goBack() {
    if (currentType === 'group') showScreen('screen-groups');
    else if (currentType === 'teacher') showScreen('screen-teachers');
    else showScreen('screen-main');
}

function getMonday(d) {
    d = new Date(d);
    var day = d.getDay(), diff = d.getDate() - day + (day == 0 ? -6 : 1);
    return new Date(d.setDate(diff));
}

function updateWeekUI() {
    const monday = getMonday(currentDate);
    const daysContainer = document.getElementById('days-container');
    if (!daysContainer) return;
    let html = '';
    const dayNames = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
    for (let i = 0; i < 6; i++) {
        let d = new Date(monday);
        d.setDate(monday.getDate() + i);
        let isActive = d.getDate() === currentDate.getDate() && d.getMonth() === currentDate.getMonth();
        html += `<div class="day-item ${isActive ? 'active' : ''}" onclick="selectDay(${d.getTime()})">
        <div class="day-name">${dayNames[i]}</div>
        <div class="day-num">${d.getDate()}</div>
        </div>`;
    }
    daysContainer.innerHTML = html;
    let saturday = new Date(monday);
    saturday.setDate(monday.getDate() + 5);
    const opt = { day: 'numeric', month: 'short' };
    let strMon = monday.toLocaleDateString('ru-RU', opt).replace('.', '');
    let strSat = saturday.toLocaleDateString('ru-RU', opt).replace('.', '');
    document.getElementById('week-range').innerText = strMon + ' – ' + strSat + '.';
}

function selectDay(timestamp) {
    currentDate = new Date(timestamp);
    saveState();
    updateWeekUI();
    loadSchedule();
}

function changeWeek(delta) {
    currentDate.setDate(currentDate.getDate() + (delta * 7));
    saveState();
    updateWeekUI();
    loadSchedule();
}

function getTimeForPair(pairNum, dayOfWeek, isDistance) {
    if (isDistance) {
        switch (pairNum) {
            case "1": return "8:30–9:30"; case "2": return "9:40–10:40";
            case "3": return "10:50–11:50"; case "4": return "12:00–13:00";
            default: return "";
        }
    }
    if (dayOfWeek === 1) {
        switch (pairNum) {
            case "0": return "8:30–9:15"; case "1": return "9:20–10:50";
            case "2": return "11:00–12:30"; case "3": return "13:15–14:45";
            case "4": return "14:55–16:25"; default: return "";
        }
    }
    if (dayOfWeek === 6) {
        switch (pairNum) {
            case "1": return "8:30–10:00"; case "2": return "10:10–11:40";
            case "3": return "11:50–13:20"; default: return "";
        }
    }
    switch (pairNum) {
        case "1": return "8:30–10:00"; case "2": return "10:10–11:40";
        case "3": return "12:25–13:55"; case "4": return "14:05–15:35";
        default: return "";
    }
}

async function loadSchedule() {
    showLoader(true);
    const targetDay = currentDate.getDate();
    const targetMonth = currentDate.getMonth() + 1;
    const targetYear = currentDate.getFullYear();
    const jsDay = currentDate.getDay(); 
    const ourDay = jsDay === 0 ? 7 : jsDay; 
    
    if (!cachedData) {
        try { 
            cachedData = await fetchSheet(RANGE_SCHEDULE); 
        } catch (e) { 
            document.getElementById('schedule-list').innerHTML = '<p style="text-align:center; color:#888; margin-top:20px; font-size:14px;">Нет подключения к интернету.</p>';
            showLoader(false); 
            return; 
        }
    }

    let lessonsArray = [];
    for (let row of cachedData) {
        if (row.length < 11) continue;
        
        let day = parseInt(row[0]), month = parseInt(row[1]), year = parseInt(row[2]);
        if (day !== targetDay || month !== targetMonth || year !== targetYear) continue;

        let pairNum = row[3] || '';
        let group = row[4] || '';
        let subject = row[6] || '';
        let room = row[7] || '';
        let teacher = `${row[8] || ''} ${row[9] || ''} ${row[10] || ''}`.replace(/\s+/g, ' ').trim();

        if (currentType === 'group' && group.toLowerCase() !== currentName.toLowerCase()) continue;
        if (currentType === 'teacher' && teacher.toLowerCase() !== currentName.toLowerCase()) continue;

        let cleanSubject = subject.toLowerCase().replace(/[^а-яёa-z]/g, '');
        let cleanRoom = room.toLowerCase().replace(/[^а-яёa-z]/g, '');
        
        let isDistance = cleanSubject.includes('до') || cleanSubject.includes('дистант') ||
                         cleanRoom.includes('до') || cleanRoom.includes('дистант');
                         
        let timeStr = getTimeForPair(pairNum, ourDay, isDistance);

        lessonsArray.push({
            pairNum: pairNum,
            subject: subject,
            room: room, 
            displayTeacher: currentType === 'teacher' ? group : teacher,
            timeStr: timeStr
        });
    }

    lessonsArray.sort((a, b) => {
        let numA = parseInt(a.pairNum) || 0;
        let numB = parseInt(b.pairNum) || 0;
        return numA - numB;
    });

    let html = '';
    for (let lesson of lessonsArray) {
        let numberStr = lesson.pairNum === '0' ? '' : lesson.pairNum + '.';
        html += `
            <div class="lesson-card">
                <div class="lesson-top">
                    <span class="lesson-num">${numberStr}</span>
                    <span class="lesson-title">${escapeHtml(lesson.subject)}</span>
                </div>
                <div class="lesson-time">${escapeHtml(lesson.timeStr)}</div>
                <div class="lesson-bottom">
                    <div class="lesson-teacher"><span style="color:#1A237E;margin-right:6px;">👤</span>${escapeHtml(lesson.displayTeacher)}</div>
                    <div class="lesson-room">${escapeHtml(lesson.room)}</div>
                </div>
            </div>
        `;
    }

    if (html === '') html = '<p style="text-align:center; color:#888; margin-top:20px; font-size:14px;">На этот день пар нет</p>';
    document.getElementById('schedule-list').innerHTML = html;
    showLoader(false);
}

function showLoader(show) {
    const loader = document.getElementById('loader');
    if (loader) loader.classList.toggle('active', show);
}

window.updateData = async () => {
    cachedData = null;
    allGroups = [];
    allTeachers = [];
    localStorage.removeItem('btt_cache_' + RANGE_GROUPS);
    localStorage.removeItem('btt_cache_' + RANGE_TEACHER_LAST);
    localStorage.removeItem('btt_cache_' + RANGE_TEACHER_FIRST);
    localStorage.removeItem('btt_cache_' + RANGE_TEACHER_MIDDLE);
    localStorage.removeItem('btt_cache_' + RANGE_SCHEDULE);
    await loadStats();
    if (document.getElementById('screen-groups').classList.contains('active')) await loadGroups();
    else if (document.getElementById('screen-teachers').classList.contains('active')) await loadTeachers();
    else if (document.getElementById('screen-schedule').classList.contains('active')) await loadSchedule();
};

(function initPullToRefresh() {
    let startY = 0;
    let pulling = false;
    let isRefreshing = false;
    const THRESHOLD = 70;
    document.addEventListener('touchstart', (e) => {
        if (isRefreshing) return;
        const scroller = document.querySelector('.screen.active .content');
        if (scroller && scroller.scrollTop <= 0) {
            startY = e.touches.item(0).clientY;
            pulling = true;
        }
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
        if (!pulling || isRefreshing) return;
        const delta = e.touches.item(0).clientY - startY;
        if (delta > THRESHOLD) {
            pulling = false;
            isRefreshing = true;
            showLoader(true);
            window.updateData().finally(() => {
                showLoader(false);
                setTimeout(() => { isRefreshing = false; }, 400);
            });
        }
    }, { passive: true });
    document.addEventListener('touchend', () => { pulling = false; }, { passive: true });
})();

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
// Показ баннера, если уведомления не включены
function checkNotificationBanner() {
    const banner = document.getElementById('notif-banner');
    if (!banner) return;
    
    // Показываем баннер, если уведомления не включены и разрешение еще не запрашивалось
    if (!getNotificationsEnabled() && Notification.permission === 'default') {
        banner.style.display = 'flex';
    } else {
        banner.style.display = 'none';
    }
}

// Обработчик кнопки на баннере
async function enableNotificationsFromBanner() {
    const banner = document.getElementById('notif-banner');
    if (banner) banner.style.display = 'none';

    // Включаем уведомления
    localStorage.setItem('btt_notifications', 'on');
    await toggleNotifications(); // Твоя функция запроса разрешения
}

// Вызываем проверку баннера при загрузке
window.addEventListener('load', () => {
    setTimeout(checkNotificationBanner, 2000); // Ждем 2 секунды и показываем баннер
});