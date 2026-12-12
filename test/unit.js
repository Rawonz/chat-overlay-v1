const assert = require('assert'), path = require('path');
const d = process.env.APP_DIR || path.join(__dirname, '..');
const f = require(d + '/renderer/filter.js'), t = require(d + '/twitch.js'), y = require(d + '/youtube.js');
const k = require(d + '/kick.js').handleEvent, tk = require(d + '/tiktok.js'), { createEmoteStore } = require(d + '/emotes.js');
const r = (l) => t.toRemoval(t.parseLine(l));
assert.deepStrictEqual(r('@target-msg-id=abc :tmi.twitch.tv CLEARMSG #k :x'), { id: 'abc' });
assert.deepStrictEqual(r(':tmi.twitch.tv CLEARCHAT #k :Veli'), { user: 'veli' });
assert.deepStrictEqual(r(':tmi.twitch.tv CLEARCHAT #k'), { all: true });
assert.deepStrictEqual(y.toRemoval({ removeChatItemAction: { targetItemId: 'z' } }), { id: 'z' });
assert.strictEqual(y.toRemoval({}), null);
const c = { bots: ['nightbot'], hideBots: true, blockedUsers: '@Troll', blockedWords: '', highlightWords: '', channels: {}, showEvents: true };
assert(f.shouldHide({ username: '@troll', text: 'a' }, c));
assert(f.shouldHide({ username: '@Nightbot', text: 'a' }, c));
assert(!f.shouldHide({ username: 'ali', text: 'a' }, c));
assert(f.shouldHide({ username: 'ali', text: 'x', event: 'sub' }, { ...c, showEvents: false }));
assert(!f.shouldHide({ username: 'nightbot', text: '!x', event: 'sub' }, c));
// twitch bildirimleri
const n = (l) => t.toNotice(t.parseLine(l));
assert.strictEqual(n('@msg-id=resub;msg-param-cumulative-months=6;display-name=Ali;id=1 :tmi.twitch.tv USERNOTICE #k :selam').data.months, 6);
assert.strictEqual(n('@msg-id=raid;msg-param-viewerCount=42;display-name=Ali :tmi.twitch.tv USERNOTICE #k').data.viewers, 42);
assert.strictEqual(n('@msg-id=subgift;msg-param-community-gift-id=9;display-name=Ali :tmi.twitch.tv USERNOTICE #k'), null);
assert.strictEqual(n('@msg-id=ritual;display-name=Ali :tmi.twitch.tv USERNOTICE #k'), null);
assert.deepStrictEqual(t.toMessage(t.parseLine('@bits=100;display-name=Ali :ali!a@a PRIVMSG #k :cheer100')).data, { amount: 100 });
// kick olayları
const got = [], rem = [];
const h = (e) => k(e, { onMessage: (m) => got.push(m), onRemove: (x) => rem.push(x) });
h({ type: 'message_deleted', message_id: 'm1' }); h({ type: 'user_banned', user: { username: 'Ali' } }); h({ type: 'chatroom_cleared' });
assert.deepStrictEqual(rem, [{ id: 'm1' }, { user: 'ali' }, { all: true }]);
h({ type: 'subscription', username: 'Ali', months: 3 }); h({ type: 'host', host_username: 'B', viewers: 9 });
h({ type: 'gifted_subscriptions', gifter: 'C', recipients: ['a', 'b'] });
assert.deepStrictEqual(got.map((m) => m.event), ['sub', 'raid', 'subgift']); assert.strictEqual(got[2].data.count, 2);
// youtube üyelik / bağış
assert.strictEqual(y.toMessage({ addChatItemAction: { item: { liveChatPaidMessageRenderer: { id: 'p', authorName: { simpleText: 'Z' }, purchaseAmountText: { simpleText: '₺50' } } } } }).event, 'donation');
assert.strictEqual(y.toMessage({ addChatItemAction: { item: { liveChatMembershipItemRenderer: { id: 'q', authorName: { simpleText: 'Z' }, headerSubtext: { runs: [{ text: 'Hoş geldin' }] } } } } }).event, 'member');
assert.strictEqual(y.toMessage({ addChatItemAction: { item: { liveChatViewerEngagementMessageRenderer: {} } } }), null);
// tiktok
assert.strictEqual(tk.toChat({ comment: 'hi', user: { uniqueId: 'Bob', nickname: 'Bobby', userId: '5' }, common: { msgId: '77' } }).username, 'Bobby');
assert.strictEqual(tk.toGift({ giftDetails: { giftType: 1, giftName: 'Rose' }, repeatEnd: 0, user: {} }), null);
assert.strictEqual(tk.toGift({ giftDetails: { giftType: 1, giftName: 'Rose' }, repeatEnd: 1, repeatCount: 3, user: {} }).data.count, 3);
assert.deepStrictEqual(tk.toRemovals({ deleteMsgIdsList: ['1'], deleteUserIdsList: ['9'] }), [{ id: '1' }, { user: '9' }]);
// emote'lar
(async () => {
  const store = createEmoteStore(async (u) => {
    if (u.includes('7tv.io/v3/emote-sets/global')) return { emotes: [{ name: 'OMEGALUL', data: { id: 'A1' } }] };
    if (u.includes('betterttv') && u.includes('global')) throw new Error('down');
    if (u.includes('frankerfacez') && u.includes('set/global')) return { sets: { 3: { emoticons: [{ name: 'ZrehplaR', urls: { 1: '//cdn.frankerfacez.com/emote/1/1' } }] } } };
    throw new Error('404');
  });
  await store.loadChannel('twitch', { id: '1', login: 'x' });
  const out = store.apply('twitch', 'hey OMEGALUL [twemote:25:Kappa] ZrehplaR');
  assert(out.includes('[xemote:https%3A%2F%2Fcdn.7tv.app%2Femote%2FA1%2F2x.webp:OMEGALUL]'), out);
  assert(out.includes('[twemote:25:Kappa]') && out.includes('[xemote:https%3A%2F%2Fcdn.frankerfacez.com'), out);
  console.log('GECTI birim testleri');
})().catch((e) => { console.error('KALDI', e); process.exit(1); });
