// 心跳检测间隔（毫秒）
const HEARTBEAT_INTERVAL = 60 * 60 * 1000; // 1小时
let heartbeatTimer = null;

// 开始心跳检测
function startHeartbeat() {
    // 立即执行一次
    checkHeartbeat();

    // 设置定时器
    heartbeatTimer = setInterval(checkHeartbeat, HEARTBEAT_INTERVAL);
}

// 停止心跳检测
function stopHeartbeat() {
    if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
    }
}

// 检查心跳，并更新顶栏在线状态（节点缺失时直接返回，避免整页中断）
async function checkHeartbeat() {
    const statusIndicator = document.getElementById('status-indicator');
    if (!statusIndicator) {
        return;
    }
    const statusDot = statusIndicator.querySelector('.status-dot');
    const statusText = document.getElementById('status-text');
    if (!statusDot || !statusText) {
        return;
    }

    try {
        const response = await fetch('/router/getVersion', {
            method: 'GET',
            headers: {
                'Content-Type': 'application/json'
            }
        });

        const data = await response.json();
        if (response.ok) {
            statusDot.classList.add('online');
            statusDot.classList.remove('offline');
            statusText.textContent = '在线';
        } else {
            statusDot.classList.remove('online');
            statusDot.classList.add('offline');
            statusText.textContent = '离线';
        }
    } catch (error) {
        statusDot.classList.remove('online');
        statusDot.classList.add('offline');
        statusText.textContent = '离线';
    }
}
