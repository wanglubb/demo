package com.tools.demo.dao;

import java.sql.Timestamp;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import lombok.RequiredArgsConstructor;

/**
 * code_py_save 表访问，字段名按 DDL 原样读写。
 */
@Repository
@RequiredArgsConstructor
public class CodeSnippetDao {

    private final JdbcTemplate jdbcTemplate;

    private static final RowMapper<Map<String, Object>> ROW_MAPPER = (rs, rowNum) -> {
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", rs.getString("id"));
        row.put("code_py", rs.getString("code_py"));
        row.put("descripts", rs.getString("descripts"));
        Timestamp created = rs.getTimestamp("create_date");
        Timestamp updated = rs.getTimestamp("update_date");
        row.put("create_date", created == null ? null : created.toInstant().toString());
        row.put("update_date", updated == null ? null : updated.toInstant().toString());
        return row;
    };

    /**
     * 按更新时间倒序列出全部片段。
     */
    public List<Map<String, Object>> listAll() {
        return jdbcTemplate.query(
                "SELECT id, code_py, descripts, create_date, update_date FROM code_py_save ORDER BY update_date DESC",
                ROW_MAPPER);
    }

    /**
     * 按主键查询一条，不存在返回 null。
     */
    public Map<String, Object> findById(String id) {
        List<Map<String, Object>> rows = jdbcTemplate.query(
                "SELECT id, code_py, descripts, create_date, update_date FROM code_py_save WHERE id = ?",
                ROW_MAPPER,
                id);
        return rows.isEmpty() ? null : rows.get(0);
    }

    /**
     * 插入新片段并返回刚写入的行（含生成的 UUID）。
     */
    public Map<String, Object> insert(String codePy, String descripts) {
        String id = UUID.randomUUID().toString();
        jdbcTemplate.update(
                "INSERT INTO code_py_save (id, code_py, descripts) VALUES (?, ?, ?)",
                id, codePy, descripts);
        return findById(id);
    }

    /**
     * 按主键更新代码与描述，返回影响行数。
     */
    public int update(String id, String codePy, String descripts) {
        return jdbcTemplate.update(
                "UPDATE code_py_save SET code_py = ?, descripts = ? WHERE id = ?",
                codePy, descripts, id);
    }

    /**
     * 按主键删除，返回影响行数。
     */
    public int delete(String id) {
        return jdbcTemplate.update("DELETE FROM code_py_save WHERE id = ?", id);
    }
}
