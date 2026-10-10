/**
 * 代码片段页签：列表、折叠、复制、新增、编辑保存、删除。
 * JSON 字段名保持 code_py / descripts，与表结构一致。
 */
(function () {
    const DESCRIPT_MAX = 512;
    const gallery = document.getElementById('code-gallery');
    const addBtn = document.getElementById('code-add-btn');

    // 转义文本后再写入 HTML，避免代码内容被当成标签
    function escapeHtml(text) {
        return String(text == null ? '' : text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function jsonHeaders() {
        return {
            'Content-Type': 'application/json',
            'Accept': 'application/json'
        };
    }

    // 未登录时后端对 /code/** 返回 HTTP 401 JSON，这里统一跳回登录页
    function handleAuth(response) {
        if (response.status === 401) {
            window.location.href = '/mobius.html';
            return true;
        }
        return false;
    }

    async function copyText(text) {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return;
        }
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
    }

    function showMsg(card, text) {
        const msg = card.querySelector('[data-msg]');
        if (!msg) return;
        if (!text) {
            msg.textContent = '';
            msg.classList.remove('is-visible');
            return;
        }
        msg.textContent = text;
        msg.classList.add('is-visible');
    }

    function highlight(card) {
        const editor = card.querySelector('[data-editor]');
        const preview = card.querySelector('[data-preview]');
        if (!editor || !preview) return;
        const source = editor.value || '';
        preview.innerHTML = '<pre class="line-numbers"><code class="language-python"></code></pre>';
        const codeEl = preview.querySelector('code');
        codeEl.textContent = source;
        if (window.Prism) {
            Prism.highlightElement(codeEl);
        }
    }

    // 进入编辑态：只显示 textarea，避免与高亮预览叠两份
    function enterEdit(card) {
        if (!card || card.classList.contains('is-editing')) return;
        card.classList.add('is-editing');
        const editor = card.querySelector('[data-editor]');
        if (editor) {
            editor.focus();
            // 光标移到末尾，方便继续输入
            const len = editor.value.length;
            try {
                editor.setSelectionRange(len, len);
            } catch (e) { /* ignore */ }
        }
    }

    // 退出编辑态：刷新彩色预览后只显示 preview
    function exitEdit(card) {
        if (!card || !card.classList.contains('is-editing')) return;
        highlight(card);
        card.classList.remove('is-editing');
    }

    // 取出与当前卡片同一视觉行的全部卡片（按 offsetTop 归组）
    function cardsInSameRow(card) {
        if (!gallery || !card) return card ? [card] : [];
        const cards = Array.from(gallery.querySelectorAll('.code-card'));
        const top = card.offsetTop;
        return cards.filter(function (c) {
            return Math.abs(c.offsetTop - top) < 2;
        });
    }

    // 统一设置一组卡片的折叠态（同行同步用）
    function setRowCollapsed(cards, collapsed) {
        cards.forEach(function (c) {
            c.classList.toggle('is-collapsed', collapsed);
            const chrome = c.querySelector('.code-card__chrome');
            if (chrome) {
                chrome.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
            }
        });
    }

    function bindCollapse(card) {
        const chrome = card.querySelector('.code-card__chrome');
        if (!chrome) return;
        // 点击任一卡片标题栏时，同行全部同步折叠或展开
        const toggleRow = function () {
            const row = cardsInSameRow(card);
            const shouldCollapse = !card.classList.contains('is-collapsed');
            setRowCollapsed(row, shouldCollapse);
        };
        chrome.addEventListener('click', function (e) {
            // 复制、删除、描述输入不触发展开切换
            if (e.target.closest('[data-copy], [data-delete], [data-save], [data-desc], .code-card__actions')) {
                return;
            }
            toggleRow();
        });
        chrome.addEventListener('keydown', function (e) {
            if (e.target.closest('[data-copy], [data-delete], [data-save], [data-desc]')) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                toggleRow();
            }
        });
    }

    function collectPayload(card) {
        const descripts = (card.querySelector('[data-desc]') || {}).value || '';
        const codePy = (card.querySelector('[data-editor]') || {}).value || '';
        return { descripts: descripts.trim(), code_py: codePy };
    }

    function validate(payload) {
        if (!payload.code_py || !payload.code_py.trim()) {
            return '代码不能为空';
        }
        if (payload.descripts.length > DESCRIPT_MAX) {
            return '描述不能超过 512 字';
        }
        return '';
    }

    function titleFrom(item) {
        const d = (item && item.descripts) ? String(item.descripts).trim() : '';
        if (d) return d;
        if (item && item.id) return item.id;
        return '未保存草稿';
    }

    function applySaved(card, item) {
        card.dataset.id = item.id || '';
        const title = card.querySelector('[data-title]');
        if (title) title.textContent = titleFrom(item);
        const desc = card.querySelector('[data-desc]');
        if (desc) desc.value = item.descripts || '';
        const editor = card.querySelector('[data-editor]');
        if (editor) editor.value = item.code_py || '';
        highlight(card);
        card.classList.remove('is-editing');
        showMsg(card, '');
    }

    function buildCard(item) {
        const card = document.createElement('article');
        card.className = 'code-card';
        if (item && item.id) {
            card.dataset.id = item.id;
        }
        const desc = item && item.descripts ? item.descripts : '';
        const codePy = item && item.code_py ? item.code_py : '';
        card.innerHTML =
            '<div class="code-card__chrome" role="button" tabindex="0" aria-expanded="true" title="点击折叠/展开">' +
                '<div class="code-card__meta">' +
                    '<h2 class="code-card__title" data-title>' + escapeHtml(titleFrom(item || {})) + '</h2>' +
                    '<input class="code-card__desc-input" data-desc maxlength="512" placeholder="描述（可选）" value="' + escapeHtml(desc) + '">' +
                '</div>' +
                '<span class="code-card__chevron" aria-hidden="true"></span>' +
                '<div class="code-card__actions">' +
                    '<button type="button" class="btn btn--ghost btn--sm" data-copy>复制</button>' +
                    '<button type="button" class="btn btn--ghost btn--sm" data-save>保存</button>' +
                    '<button type="button" class="btn btn--ghost btn--sm" data-delete>删除</button>' +
                '</div>' +
            '</div>' +
            '<div class="code-card__body">' +
                '<div class="code-card__body-inner">' +
                    '<textarea class="code-card__editor" data-editor spellcheck="false" placeholder="在此编辑 Python 代码"></textarea>' +
                    '<div class="code-card__preview" data-preview></div>' +
                '</div>' +
            '</div>' +
            '<p class="code-card__msg" data-msg></p>';
        const editor = card.querySelector('[data-editor]');
        editor.value = codePy;
        bindCollapse(card);
        highlight(card);

        // 点击彩色预览区域进入编辑
        const preview = card.querySelector('[data-preview]');
        if (preview) {
            preview.addEventListener('click', function () {
                enterEdit(card);
            });
        }
        // 失焦后回到彩色预览，避免 textarea 与高亮同时可见
        editor.addEventListener('blur', function () {
            exitEdit(card);
        });
        return card;
    }

    async function saveCard(card) {
        const payload = collectPayload(card);
        const err = validate(payload);
        if (err) {
            showMsg(card, err);
            return;
        }
        const id = card.dataset.id;
        const url = id ? '/code/' + encodeURIComponent(id) : '/code';
        const method = id ? 'PUT' : 'POST';
        try {
            const response = await fetch(url, {
                method: method,
                headers: jsonHeaders(),
                body: JSON.stringify(payload)
            });
            if (handleAuth(response)) return;
            const data = await response.json();
            if (data.code !== 200) {
                showMsg(card, data.message || '保存失败');
                return;
            }
            applySaved(card, data.data || {});
        } catch (e) {
            showMsg(card, '保存失败');
        }
    }

    async function deleteCard(card) {
        if (!window.confirm('确定删除该代码片段？此操作不可恢复。')) {
            return;
        }
        const id = card.dataset.id;
        if (!id) {
            card.remove();
            if (gallery && !gallery.querySelector('.code-card')) {
                renderEmpty();
            }
            return;
        }
        try {
            const response = await fetch('/code/' + encodeURIComponent(id), {
                method: 'DELETE',
                headers: jsonHeaders()
            });
            if (handleAuth(response)) return;
            const data = await response.json();
            if (data.code !== 200) {
                showMsg(card, data.message || '删除失败');
                return;
            }
            card.remove();
            if (gallery && !gallery.querySelector('.code-card')) {
                renderEmpty();
            }
        } catch (e) {
            showMsg(card, '删除失败');
        }
    }

    function renderEmpty() {
        if (!gallery) return;
        gallery.textContent = '';
        const p = document.createElement('p');
        p.className = 'code-empty';
        p.textContent = '暂无代码片段，点击「新增」创建。';
        gallery.appendChild(p);
    }

    function clearEmpty() {
        if (!gallery) return;
        const empty = gallery.querySelector('.code-empty');
        if (empty) empty.remove();
    }

    async function loadList() {
        if (!gallery) return;
        gallery.textContent = '';
        try {
            const response = await fetch('/code/list', {
                method: 'GET',
                headers: jsonHeaders()
            });
            if (handleAuth(response)) return;
            const data = await response.json();
            if (data.code !== 200) {
                renderEmpty();
                return;
            }
            const list = Array.isArray(data.data) ? data.data : [];
            if (!list.length) {
                renderEmpty();
                return;
            }
            list.forEach(function (item) {
                gallery.appendChild(buildCard(item));
            });
        } catch (e) {
            renderEmpty();
        }
    }

    if (gallery) {
        gallery.addEventListener('click', function (e) {
            const card = e.target.closest('.code-card');
            if (!card) return;
            if (e.target.closest('[data-save]')) {
                saveCard(card);
            } else if (e.target.closest('[data-delete]')) {
                deleteCard(card);
            } else if (e.target.closest('[data-copy]')) {
                const editor = card.querySelector('[data-editor]');
                const btn = e.target.closest('[data-copy]');
                copyText(editor ? editor.value : '').then(function () {
                    const old = btn.textContent;
                    btn.textContent = '已复制';
                    setTimeout(function () { btn.textContent = old; }, 1500);
                }).catch(function () {
                    showMsg(card, '复制失败');
                });
            }
        });
    }

    if (addBtn) {
        addBtn.addEventListener('click', function () {
            if (!gallery) return;
            clearEmpty();
            const card = buildCard({ descripts: '', code_py: '' });
            gallery.insertBefore(card, gallery.firstChild);
            // 新建草稿直接进入编辑态
            enterEdit(card);
        });
    }

    document.addEventListener('DOMContentLoaded', function () {
        loadList();
    });
})();
