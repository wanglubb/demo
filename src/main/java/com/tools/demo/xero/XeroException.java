package com.tools.demo.xero;

/**
 * 还没打到 Xero，或令牌流程本身失败。这类错误不写操作记录。
 */
public class XeroException extends RuntimeException {

    private final int status;

    public XeroException(int status, String message) {
        super(message);
        this.status = status;
    }

    public int getStatus() {
        return status;
    }
}
