package com.tools.demo.controller;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

@SpringBootTest
@AutoConfigureMockMvc
class CodeSnippetControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    /**
     * 登录并返回带 Session 的请求会话。
     */
    private MockHttpSession login() throws Exception {
        MvcResult result = mockMvc.perform(post("/auth/login")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"demo\",\"password\":\"demo123\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andReturn();
        return (MockHttpSession) result.getRequest().getSession();
    }

    @Test
    void listWithoutLoginReturnsJson401() throws Exception {
        mockMvc.perform(get("/code/list"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value(401));
    }

    @Test
    void emptyCodeReturnsBody400() throws Exception {
        MockHttpSession session = login();
        mockMvc.perform(post("/code")
                .session(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code_py\":\"\",\"descripts\":\"x\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(400));
    }

    @Test
    void crudRoundTripKeepsSnakeCaseFields() throws Exception {
        MockHttpSession session = login();
        MvcResult created = mockMvc.perform(post("/code")
                .session(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code_py\":\"print(1)\",\"descripts\":\"junit\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.code_py").value("print(1)"))
                .andExpect(jsonPath("$.data.descripts").value("junit"))
                .andReturn();

        JsonNode data = objectMapper.readTree(created.getResponse().getContentAsString()).path("data");
        String id = data.path("id").asText();

        mockMvc.perform(put("/code/" + id)
                .session(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code_py\":\"print(2)\",\"descripts\":\"junit-upd\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200))
                .andExpect(jsonPath("$.data.code_py").value("print(2)"));

        mockMvc.perform(delete("/code/" + id)
                .session(session)
                .contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(200));

        mockMvc.perform(put("/code/" + id)
                .session(session)
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"code_py\":\"print(3)\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.code").value(404));
    }
}
