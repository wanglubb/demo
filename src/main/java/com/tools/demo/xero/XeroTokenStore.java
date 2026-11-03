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
    static final String OAUTH = "demo:xero:oauth";
    static final String LOCK = "demo:xero:refresh-lock";
    private static final long STATE_SECONDS = 600;
    private static final long OAUTH_SECONDS = 60L * 24 * 60 * 60;

    private final RedisUtil redisUtil;
    private final RedisTemplate<String, Object> redisTemplate;

    public XeroTokenStore(RedisUtil redisUtil, RedisTemplate<String, Object> redisTemplate) {
        this.redisUtil = redisUtil;
        this.redisTemplate = redisTemplate;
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
     * 写入一对令牌。键的过期跟刷新令牌走，约 60 天，并在成功刷新后续期。
     */
    public void saveOauth(String accessToken, String refreshToken, long expiresInSeconds, String scope) {
        Map<String, Object> session = new LinkedHashMap<>();
        session.put("accessToken", accessToken);
        session.put("refreshToken", refreshToken);
        session.put("accessExpiresAt", System.currentTimeMillis() + expiresInSeconds * 1000);
        session.put("scope", scope == null ? "" : scope);
        redisUtil.set(OAUTH, session, OAUTH_SECONDS);
    }

    /**
     * 读取令牌。没有授权时返回 null。
     */
    @SuppressWarnings("unchecked")
    public Map<String, Object> readOauth() {
        Object value = redisUtil.get(OAUTH);
        if (value instanceof Map<?, ?> map) {
            return (Map<String, Object>) map;
        }
        return null;
    }

    /**
     * 只有 Xero 明确拒绝刷新时才删掉令牌。超时不删。
     */
    public void clearOauth() {
        redisUtil.del(OAUTH);
    }

    public boolean hasOauth() {
        return readOauth() != null;
    }

    /**
     * 抢刷新锁。没抢到返回 false，调用方等待后重读令牌。
     */
    public boolean tryLock() {
        Boolean ok = redisTemplate.opsForValue().setIfAbsent(LOCK, "1", Duration.ofSeconds(30));
        return Boolean.TRUE.equals(ok);
    }

    /**
     * 释放刷新锁。
     */
    public void unlock() {
        redisUtil.del(LOCK);
    }
}
