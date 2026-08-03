const express = require('express');
const WebSocket = require('ws');
const http = require('http');
const axios = require('axios');
const cors = require('cors');
const path = require('path');

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ 
    server,
    // Разрешаем все соединения
    verifyClient: () => true
});

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Логирование всех запросов
app.use((req, res, next) => {
    console.log(`📡 ${req.method} ${req.url}`);
    next();
});

const clients = new Map();

wss.on('connection', (ws, req) => {
    const clientId = Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    clients.set(clientId, ws);
    console.log(`🟢 Клиент ${clientId} подключён (${wss.clients.size} всего)`);

    ws.send(JSON.stringify({
        type: 'welcome',
        clientId: clientId,
        message: '✅ Подключено к прокси-серверу',
        timestamp: new Date().toISOString()
    }));

    ws.on('message', async (message) => {
        try {
            const data = JSON.parse(message);
            console.log(`📩 [${clientId}] ${data.type}`);

            switch (data.type) {
                case 'ping':
                    ws.send(JSON.stringify({ type: 'pong', time: Date.now() }));
                    break;

                case 'fetch':
                    try {
                        const response = await axios({
                            method: data.method || 'GET',
                            url: data.url,
                            headers: data.headers || {},
                            data: data.body || null,
                            timeout: 30000,
                            validateStatus: () => true
                        });
                        ws.send(JSON.stringify({
                            type: 'response',
                            id: data.id,
                            data: response.data,
                            status: response.status,
                            fromProxy: true
                        }));
                    } catch (err) {
                        ws.send(JSON.stringify({
                            type: 'error',
                            id: data.id,
                            message: err.message
                        }));
                    }
                    break;

                case 'getIP':
                    try {
                        const ipRes = await axios.get('https://api.ipify.org?format=json', { timeout: 10000 });
                        ws.send(JSON.stringify({
                            type: 'ip',
                            id: data.id,
                            ip: ipRes.data.ip,
                            fromProxy: true
                        }));
                    } catch (err) {
                        ws.send(JSON.stringify({
                            type: 'error',
                            id: data.id,
                            message: 'Не удалось получить IP'
                        }));
                    }
                    break;

                case 'getPing':
                    // Измеряем пинг до разных серверов
                    const pingResults = await measurePing();
                    ws.send(JSON.stringify({
                        type: 'pings',
                        id: data.id,
                        pings: pingResults
                    }));
                    break;

                case 'status':
                    ws.send(JSON.stringify({
                        type: 'status',
                        clients: wss.clients.size,
                        serverTime: new Date().toISOString()
                    }));
                    break;

                default:
                    ws.send(JSON.stringify({
                        type: 'error',
                        message: `Неизвестный тип: ${data.type}`
                    }));
            }
        } catch (error) {
            console.error('❌ Ошибка:', error.message);
            ws.send(JSON.stringify({
                type: 'error',
                message: error.message || 'Ошибка обработки'
            }));
        }
    });

    ws.on('close', () => {
        clients.delete(clientId);
        console.log(`🔴 Клиент ${clientId} отключён (${wss.clients.size} осталось)`);
    });

    ws.on('error', (error) => {
        console.error(`⚠️ [${clientId}] Ошибка:`, error.message);
    });
});

// Функция измерения пинга до разных серверов
async function measurePing() {
    const servers = [
        { id: 'us', name: 'США', flag: '🇺🇸', url: 'https://www.google.com' },
        { id: 'de', name: 'Германия', flag: '🇩🇪', url: 'https://www.google.de' },
        { id: 'nl', name: 'Нидерланды', flag: '🇳🇱', url: 'https://www.google.nl' },
        { id: 'ru', name: 'Россия', flag: '🇷🇺', url: 'https://www.yandex.ru' },
        { id: 'jp', name: 'Япония', flag: '🇯🇵', url: 'https://www.google.co.jp' }
    ];

    const results = [];
    for (const server of servers) {
        const start = Date.now();
        try {
            await axios.get(server.url, { timeout: 5000 });
            const ping = Date.now() - start;
            results.push({ ...server, ping: Math.min(ping, 500) });
        } catch (error) {
            results.push({ ...server, ping: 999 });
        }
    }
    return results;
}

// HTTP API
app.get('/api/status', (req, res) => {
    res.json({ 
        status: 'running', 
        clients: wss.clients.size,
        uptime: process.uptime()
    });
});

app.get('/api/ping', async (req, res) => {
    const pings = await measurePing();
    res.json(pings);
});

const PORT = process.env.PORT || 8080;
server.listen(PORT, '0.0.0.0', () => {
    console.log('═══════════════════════════════════════');
    console.log('🚀 ПРОКСИ-СЕРВЕР ЗАПУЩЕН');
    console.log(`📡 WebSocket: ws://localhost:${PORT}`);
    console.log(`🌐 HTTP: http://localhost:${PORT}`);
    console.log(`🔄 API: http://localhost:${PORT}/api/status`);
    console.log('═══════════════════════════════════════');
});