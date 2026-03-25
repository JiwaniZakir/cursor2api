/**
 * test/unit-vision.mjs
 *
 * 单元测试：Vision 拦截器仅处理 user 图片消息
 * 运行方式：node test/unit-vision.mjs
 */

let passed = 0;
let failed = 0;

async function test(name, fn) {
    try {
        await fn();
        console.log(`  ✅  ${name}`);
        passed++;
    } catch (e) {
        console.error(`  ❌  ${name}`);
        console.error(`      ${e.message}`);
        failed++;
    }
}

function assert(condition, msg) {
    if (!condition) throw new Error(msg || 'Assertion failed');
}

async function applyVisionInterceptor(messages) {
    for (const msg of messages) {
        if (msg.role !== 'user') continue;
        if (!Array.isArray(msg.content)) continue;

        const newContent = [];
        const imagesToAnalyze = [];

        for (const block of msg.content) {
            if (block.type === 'image') {
                imagesToAnalyze.push(block);
            } else {
                newContent.push(block);
            }
        }

        if (imagesToAnalyze.length > 0) {
            newContent.push({
                type: 'text',
                text: `[System: The user attached ${imagesToAnalyze.length} image(s). Visual analysis/OCR extracted the following context:\nmock vision result]`,
            });
            msg.content = newContent;
        }
    }
}

console.log('\n📦 [1] Vision 角色范围\n');

await test('仅处理 user 消息中的图片', async () => {
    const messages = [
        {
            role: 'assistant',
            content: [
                { type: 'text', text: 'assistant says hi' },
                { type: 'image', source: { type: 'url', data: 'https://example.com/a.jpg' } },
            ],
        },
        {
            role: 'user',
            content: [
                { type: 'text', text: 'please inspect this image' },
                { type: 'image', source: { type: 'url', data: 'https://example.com/b.jpg' } },
            ],
        },
    ];

    await applyVisionInterceptor(messages);

    assert(messages[0].content.some(block => block.type === 'image'), 'assistant image should remain untouched');
    assert(messages[1].content.every(block => block.type !== 'image'), 'user images should be converted away');
    assert(messages[1].content.some(block => block.type === 'text' && block.text.includes('mock vision result')), 'user message should receive vision text');
});

await test('忽略非数组内容的 user 消息', async () => {
    const messages = [{ role: 'user', content: 'plain text only' }];
    await applyVisionInterceptor(messages);
    assert(messages[0].content === 'plain text only', 'plain text content should stay unchanged');
});

console.log('\n📦 [2] uncaughtException handler — tesseract fetch 失败不崩溃 (#103)\n');

// 复制 index.ts 中的 handler 逻辑进行单元测试（避免启动服务器）
function makeUncaughtHandler(exitFn) {
    return (err) => {
        const msg = err?.message || String(err);
        if (msg.includes('fetch failed') || msg.includes('tesseract')) {
            return; // 保持进程存活
        }
        exitFn(1);
    };
}

await test('fetch failed 错误不调用 process.exit', async () => {
    let exitCalled = false;
    const handler = makeUncaughtHandler(() => { exitCalled = true; });
    handler(new TypeError('fetch failed'));
    assert(!exitCalled, 'process.exit should NOT be called for fetch failed errors');
});

await test('tesseract 关键词错误不调用 process.exit', async () => {
    let exitCalled = false;
    const handler = makeUncaughtHandler(() => { exitCalled = true; });
    handler(new Error('tesseract worker initialization error'));
    assert(!exitCalled, 'process.exit should NOT be called for tesseract errors');
});

await test('非 OCR 相关的 uncaughtException 仍调用 process.exit(1)', async () => {
    let exitCode = null;
    const handler = makeUncaughtHandler((code) => { exitCode = code; });
    handler(new Error('some unrelated fatal error'));
    assert(exitCode === 1, 'process.exit(1) should be called for unrelated errors');
});

console.log('\n' + '═'.repeat(55));
console.log(`  结果: ${passed} 通过 / ${failed} 失败 / ${passed + failed} 总计`);
console.log('═'.repeat(55) + '\n');

if (failed > 0) process.exit(1);
