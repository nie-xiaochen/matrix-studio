import * as douyin from './douyin-driver.js';
import * as xiaohongshu from './xiaohongshu-driver.js';
import * as kuaishou from './kuaishou-driver.js';
import * as wechatChannels from './wechat-channels-driver.js';
import * as wechatOfficial from './wechat-official-driver.js';

/** Platform id → driver implementing loginWithBrowser/checkLoginWithBrowser/publishVideo. */
export const PLATFORM_DRIVERS = Object.freeze({
  douyin,
  xiaohongshu,
  kuaishou,
  wechat_channels: wechatChannels,
  wechat_official: wechatOfficial,
});
