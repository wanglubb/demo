package com.tools.demo.controller;

import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.tools.demo.dao.CodeSnippetDao;
import com.tools.demo.vo.ApiResponse;
import com.tools.demo.vo.CodeSnippetRequest;

import lombok.RequiredArgsConstructor;

/**
 * 代码片段 CRUD，业务错误用 body.code，HTTP 仍为 200。
 */
@RestController
@RequestMapping("/code")
@RequiredArgsConstructor
public class CodeSnippetController {

    private static final Logger logger = LoggerFactory.getLogger(CodeSnippetController.class);
    private static final int DESCRIPT_MAX = 512;

    private final CodeSnippetDao codeSnippetDao;

    /**
     * 校验请求：code_py 必填，descripts 可空但不超过 512。
     * 通过返回 null，失败返回错误文案。
     */
    private String validate(CodeSnippetRequest request) {
        if (request == null || request.getCodePy() == null || request.getCodePy().trim().isEmpty()) {
            return "代码不能为空";
        }
        String descripts = request.getDescripts();
        if (descripts != null && descripts.length() > DESCRIPT_MAX) {
            return "描述不能超过 512 字";
        }
        return null;
    }

    private String emptyToNull(String value) {
        if (value == null) {
            return null;
        }
        String trimmed = value.trim();
        return trimmed.isEmpty() ? null : trimmed;
    }

    /**
     * 列出全部代码片段，按 update_date 倒序。
     */
    @GetMapping("/list")
    public ApiResponse list() {
        try {
            return ApiResponse.success(codeSnippetDao.listAll());
        } catch (Exception e) {
            logger.error("查询代码片段列表失败", e);
            return ApiResponse.error(500, "查询失败");
        }
    }

    /**
     * 新增一条片段，服务端生成 UUID。
     */
    @PostMapping
    public ApiResponse create(@RequestBody(required = false) CodeSnippetRequest request) {
        String error = validate(request);
        if (error != null) {
            return ApiResponse.error(400, error);
        }
        try {
            Map<String, Object> saved = codeSnippetDao.insert(
                    request.getCodePy(),
                    emptyToNull(request.getDescripts()));
            return ApiResponse.success(saved);
        } catch (Exception e) {
            logger.error("新增代码片段失败", e);
            return ApiResponse.error(500, "保存失败");
        }
    }

    /**
     * 按 id 更新代码与描述。
     */
    @PutMapping("/{id}")
    public ApiResponse update(@PathVariable("id") String id,
            @RequestBody(required = false) CodeSnippetRequest request) {
        String error = validate(request);
        if (error != null) {
            return ApiResponse.error(400, error);
        }
        try {
            int n = codeSnippetDao.update(id, request.getCodePy(), emptyToNull(request.getDescripts()));
            if (n == 0) {
                return ApiResponse.error(404, "记录不存在");
            }
            return ApiResponse.success(codeSnippetDao.findById(id));
        } catch (Exception e) {
            logger.error("更新代码片段失败: {}", id, e);
            return ApiResponse.error(500, "保存失败");
        }
    }

    /**
     * 按 id 删除片段。
     */
    @DeleteMapping("/{id}")
    public ApiResponse delete(@PathVariable("id") String id) {
        try {
            int n = codeSnippetDao.delete(id);
            if (n == 0) {
                return ApiResponse.error(404, "记录不存在");
            }
            return ApiResponse.success("删除成功");
        } catch (Exception e) {
            logger.error("删除代码片段失败: {}", id, e);
            return ApiResponse.error(500, "删除失败");
        }
    }
}
