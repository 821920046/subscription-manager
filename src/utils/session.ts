/**
 * 会话校验（管理员 Cookie JWT + 服务端吸销）
 *
 * 抽出来供 /admin 页面、/debug 页面复用，避免各处重复实现"验证 + 吸销"逻辑。
 */

import { Env } from '../types';
import { getConfig } from './config';
import { verifyJWT, JWTPayload } from './auth';
import { getCookieValue } from './http';

export async function getSessionUser(request: Request, env: Env): Promise<JWTPayload | null> {
  const token = getCookieValue(request.headers.get('Cookie'), 'token');
  if (!token) return null;

  const config = await getConfig(env);
  const user = await verifyJWT(token, config.jwtSecret || '');
  if (!user) return null;

  // 服务端吸销：登出后签发时间早于吸销点的 token 视为失效
  if ((config.tokenValidFrom || 0) > (user.iat || 0)) return null;

  return user;
}
