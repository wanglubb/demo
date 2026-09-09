package com.tools.demo.vo;

import com.fasterxml.jackson.annotation.JsonProperty;

import lombok.Data;

/**
 * 代码片段新增 / 更新请求体，JSON 字段与表字段同名。
 */
@Data
public class CodeSnippetRequest {

    @JsonProperty("code_py")
    private String codePy;

    @JsonProperty("descripts")
    private String descripts;
}
