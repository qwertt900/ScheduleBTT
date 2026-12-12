importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.8.0/firebase-messaging-compat.js');

// Данные из твоего google-services.json
const firebaseConfig = {
    apiKey: "AIzaSyALDtFd_N2A90Mtt8zyxT2rhRTvjd5-A3Y",
    authDomain: "schedule-btt-b6a8e.firebaseapp.com",
    projectId: "schedule-btt-b6a8e",
    storageBucket: "schedule-btt-b6a8e.appspot.com",
    messagingSenderId: "169812499308",
    appId: "1:169812499308:android:eb1069f3fd6bc25d68b149"
};

firebase.initializeApp(firebaseConfig);
const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
    console.log('[firebase-messaging-sw.js] Получено фоновое сообщение ', payload);
    
    const notificationTitle = payload.data.title || 'Расписание БТТ';
    const notificationOptions = {
        body: payload.data.body || 'Новое уведомление',
        icon: '/ScheduleBTT/logo.png', // <-- Важно: укажи правильный путь к картинке
        badge: '/ScheduleBTT/logo.png',
        vibrate: [200, 100, 200],
        requireInteraction: true 
    };

    // Вызываем показ уведомления и ловим ошибки
    self.registration.showNotification(notificationTitle, notificationOptions)
        .then(() => console.log("Уведомление успешно показано!"))
        .catch((err) => console.error("ОШИБКА показа уведомления:", err));
});