import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatFeedLine, normalizeFeed, parseDuration, splitPost, stripMarkup } from '../src/format.js'

test('splitPost separates title and markdown body', () => {
  assert.deepEqual(splitPost('标题|第一行\n第二行'), { title: '标题', content: '第一行\n第二行' })
  assert.deepEqual(splitPost('只有正文'), { title: '', content: '只有正文' })
})

test('parseDuration accepts Chinese units and seconds', () => {
  assert.equal(parseDuration('10分'), 600)
  assert.equal(parseDuration('2小时'), 7200)
  assert.equal(parseDuration('1天'), 86400)
  assert.equal(parseDuration('30'), 60)
  assert.equal(parseDuration('无效'), 600)
})

test('stripMarkup removes at tags and decodes entities', () => {
  assert.equal(stripMarkup('<at id="123">小明</at> 你好 &amp; 世界'), '小明 你好 & 世界')
})

test('normalizeFeed tolerates nested fields and formats a line', () => {
  const feed = normalizeFeed({
    feed_info: {
      feed_id: 'f1',
      title: '测试标题',
      content: '正文',
      create_time: 1766851200,
      author: '作者',
      comment_count: 3,
      prefer_count: 5,
      share_url: 'https://example.com/f1',
    },
  })
  assert.equal(feed.id, 'f1')
  assert.equal(feed.title, '测试标题')
  assert.equal(feed.comments, 3)
  assert.match(formatFeedLine(feed, 0), /1\. 测试标题/)
  assert.match(formatFeedLine(feed, 0), /https:\/\/example\.com\/f1/)
})
