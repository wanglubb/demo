package com.tools.demo.xero;

import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * 只记录已经发往 Xero 的写入。GET 和未发出的校验失败不进这张表。
 */
@Repository
public class XeroOperationLogDao {

    private final JdbcTemplate jdbcTemplate;

    public XeroOperationLogDao(JdbcTemplate jdbcTemplate) {
        this.jdbcTemplate = jdbcTemplate;
    }

    /**
     * 插入一行操作记录。摘要和错误按列宽截断，不存报文和令牌。
     */
    public void insert(String tenantId, String tenantName, String action, String httpMethod, String apiPath,
            String resourceType, String resourceId, String summary, Integer httpStatus, boolean success,
            String errorMessage) {
        jdbcTemplate.update(
                "INSERT INTO xero_operation_log (id, tenant_id, tenant_name, action, http_method, api_path, "
                        + "resource_type, resource_id, summary, http_status, success, error_message) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                UUID.randomUUID().toString(),
                tenantId,
                cut(tenantName, 255),
                action,
                httpMethod,
                cut(apiPath, 255),
                resourceType,
                resourceId,
                cut(summary, 512),
                httpStatus,
                success ? 1 : 0,
                cut(errorMessage, 1024));
    }

    private static String cut(String value, int max) {
        if (value == null) {
            return null;
        }
        return value.length() <= max ? value : value.substring(0, max);
    }
}
