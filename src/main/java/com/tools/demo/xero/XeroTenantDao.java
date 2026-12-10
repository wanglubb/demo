package com.tools.demo.xero;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;

/**
 * 授权返回的租户。表由人预先建好。查询和更新都限定当前 client-id。
 */
@Repository
public class XeroTenantDao {

    private final JdbcTemplate jdbcTemplate;
    private final XeroProperties properties;

    public XeroTenantDao(JdbcTemplate jdbcTemplate, XeroProperties properties) {
        this.jdbcTemplate = jdbcTemplate;
        this.properties = properties;
    }

    /**
     * 页头下拉。同一次授权的更新时间可能落在同一秒，再用 tenant_id 稳定排序。
     */
    public List<Map<String, Object>> list() {
        return jdbcTemplate.query(
                "SELECT id, tenant_id, tenant_type, tenant_name, update_date FROM xero_tenant "
                        + "WHERE client_id = ? ORDER BY update_date DESC, tenant_id ASC",
                (rs, rowNum) -> {
                    Map<String, Object> row = new LinkedHashMap<>();
                    row.put("id", rs.getString("id"));
                    row.put("tenantId", rs.getString("tenant_id"));
                    row.put("tenantType", rs.getString("tenant_type"));
                    row.put("tenantName", rs.getString("tenant_name"));
                    return row;
                },
                clientId());
    }

    /**
     * 业务请求发出前确认页头组织已经入库。比对的是 tenant_id，不是连接 id。
     */
    public boolean exists(String tenantId) {
        Integer count = jdbcTemplate.queryForObject(
                "SELECT COUNT(*) FROM xero_tenant WHERE client_id = ? AND tenant_id = ?",
                Integer.class,
                clientId(),
                tenantId);
        return count != null && count > 0;
    }

    /**
     * 按当前应用和 tenant_id 更新名称、类型和连接 id。没有行再插入。
     */
    public void upsert(String connectionId, String tenantId, String tenantType, String tenantName) {
        String clientId = clientId();
        int updated = jdbcTemplate.update(
                "UPDATE xero_tenant SET id = ?, tenant_type = ?, tenant_name = ? WHERE client_id = ? AND tenant_id = ?",
                connectionId, tenantType, tenantName, clientId, tenantId);
        if (updated == 0) {
            jdbcTemplate.update(
                    "INSERT INTO xero_tenant (id, client_id, tenant_id, tenant_type, tenant_name) VALUES (?, ?, ?, ?, ?)",
                    connectionId, clientId, tenantId, tenantType, tenantName);
        }
    }

    /**
     * 取组织名称，写入操作记录。不存在时返回空串。
     */
    public String nameOf(String tenantId) {
        List<String> names = jdbcTemplate.query(
                "SELECT tenant_name FROM xero_tenant WHERE client_id = ? AND tenant_id = ?",
                (rs, rowNum) -> rs.getString("tenant_name"),
                clientId(),
                tenantId);
        return names.isEmpty() || names.get(0) == null ? "" : names.get(0);
    }

    private String clientId() {
        String clientId = properties.getClientId();
        return clientId == null ? "" : clientId.trim();
    }
}
