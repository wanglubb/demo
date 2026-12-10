package com.tools.demo.xero;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.Map;

import org.springframework.data.redis.core.RedisTemplate;
import org.springframework.stereotype.Component;

import com.tools.demo.utils.RedisUtil;

/**
 * 授权状态放 Redis：一次性 state、令牌、刷新锁。当前组织不放这里。
 */
@Component
public class XeroTokenStore {

    static final String STATE_PREFIX = "demo:xero:state:";
    static final String OAUTH_PREFIX = "demo:xero:oauth:";
    static final String LOCK_PREFIX = "demo:xero:refresh-lock:";
    private static final long STATE_SECONDS = 600;
    private static final long OAUTH_SECONDS = 60L * 24 * 60 * 60;

    private final RedisUtil redisUtil;
    private final RedisTemplate<String, Object> redisTemplate;
    private final XeroProperties properties;

    public XeroTokenStore(RedisUtil redisUtil, RedisTemplate<String, Object> redisTemplate, XeroProperties properties) {
        this.redisUtil = redisUtil;
        this.redisTemplate = redisTemplate;
        this.properties = properties;
    }

    /**
     * 保存本次授权的 state，约 10 分钟。
     */
    public void saveState(String state) {
        redisUtil.set(STATE_PREFIX + state, "1", STATE_SECONDS);
    }

    /**
     * 比对并立即删除 state。不匹配或过期返回 false。
     */
    public boolean consumeState(String state) {
        if (state == null || state.isBlank()) {
            return false;
        }
        Object value = redisUtil.get(STATE_PREFIX + state);
        redisUtil.del(STATE_PREFIX + state);
        return value != null;
    }

    /**
     * 写入当前应用的一对令牌。别的 client-id 仍留在自己的键里。
     */
    public void saveOauth(String accessToken, String refreshToken, long expiresInSeconds, String scope) {
        String clientId = clientId();
        Map<String, Object> session = new LinkedHashMap<>();
        session.put("clientId", clientId);
        session.put("accessToken", accessToken);
        session.put("refreshToken", refreshToken);
        session.put("accessExpiresAt", System.currentTimeMillis() + expiresInSeconds * 1000);
        session.put("scope", scope == null ? "" : scope);
        redisUtil.set(oauthKey(clientId), session, OAUTH_SECONDS);
    }

    /**
     * 读取当前应用的令牌。没有授权，或键里的应用对不上时返回 null。
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> readOauth() {
        String clientId = clientId();
        if (clientId.isEmpty()) {
            return null;
        }
        Object value = redisUtil.get(oauthKey(clientId));
        if (!(value instanceof Map<?, ?> map)) {
            return null;
        }
        Object stored = map.get("clientId");
        if (stored != null && !clientId.equals(String.valueOf(stored))) {
            return null;
        }
        return (Map<String, Object>) map;
    }

    /**
     * 只有 Xero 明确拒绝当前应用的刷新时才删掉这一把令牌。超时不删。
     */
    public void clearOauth() {
        String clientId = clientId();
        if (!clientId.isEmpty()) {
            redisUtil.del(oauthKey(clientId));
        }
    }

    public boolean hasOauth() {
        return readOauth() != null;
    }

    /**
     * 抢当前应用的刷新锁。没抢到返回 false，调用方等待后重读令牌。
     */
    public boolean tryLock() {
        String clientId = clientId();
        if (clientId.isEmpty()) {
            return false;
        }
        Boolean ok = redisTemplate.opsForValue().setIfAbsent(lockKey(clientId), "1", Duration.ofSeconds(30));
        return Boolean.TRUE.equals(ok);
    }

    /**
     * 释放当前应用的刷新锁。
     */
    public void unlock() {
        String clientId = clientId();
        if (!clientId.isEmpty()) {
            redisUtil.del(lockKey(clientId));
        }
    }

    private String clientId() {
        String clientId = properties.getClientId();
        return clientId == null ? "" : clientId.trim();
    }

    private static String oauthKey(String clientId) {
        return OAUTH_PREFIX + clientId;
    }

    private static String lockKey(String clientId) {
        return LOCK_PREFIX + clientId;
    }
}
