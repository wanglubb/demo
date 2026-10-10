package com.tools.demo.utils;

/**
 * 北京工商相关 Redis 键名。
 * 统一使用 {应用}:{业务}:{资源} 前缀，避免在共享 Redis 上与其他系统撞键。
 */
public final class RedisKeys {

    /** 本应用北京工商缓存的命名空间 */
    public static final String PREFIX = "demo:bj:";

    /** 站点公钥，全站可共享 */
    public static final String PUB_KEY = PREFIX + "pubkey";

    /** 登录加密载荷缓存 */
    public static final String ENCRYPT_DATA = PREFIX + "encrypt-data";

    /** 工商网会话 ID */
    public static final String SESSION_ID = PREFIX + "session-id";

    /** 旧键：无前缀，仅用于读取过渡期缓存 */
    public static final String LEGACY_PUB_KEY = "pubKey";

    /** 旧键：无前缀，仅用于读取过渡期缓存 */
    public static final String LEGACY_ENCRYPT_DATA = "encryptData";

    /** 旧键：无前缀，仅用于读取过渡期缓存 */
    public static final String LEGACY_SESSION_ID = "SESSIONID";

    private RedisKeys() {
    }
}
