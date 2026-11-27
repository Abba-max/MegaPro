import { HttpInterceptorFn, HttpResponse, HttpRequest, HttpHandlerFn } from '@angular/common/http';
import { of, tap } from 'rxjs';

/**
 * In-memory cache for public GET requests (TTL: 5 minutes).
 * Admin, auth, online-users, and activity endpoints bypass caching for real-time accuracy.
 */
const cache = new Map<string, { response: HttpResponse<any>; expiry: number }>();
const TTL = 5 * 60 * 1000;

export const httpCacheInterceptor: HttpInterceptorFn = (
  req: HttpRequest<unknown>,
  next: HttpHandlerFn
) => {
  // Background tracking calls should never clear or touch the HTTP cache
  if (req.url.includes('/activity/track/')) {
    return next(req);
  }

  if (req.method !== 'GET') {
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
      cache.clear();
    }
    return next(req);
  }

  // Never cache live admin, auth, notifications, or online presence endpoints
  if (
    req.headers.has('X-Bypass-Cache') ||
    req.url.includes('/admin/') ||
    req.url.includes('/auth/me') ||
    req.url.includes('/notifications/') ||
    req.url.includes('/online-users/')
  ) {
    return next(req);
  }

  const cacheKey = req.urlWithParams;
  const cached = cache.get(cacheKey);

  if (cached && cached.expiry > Date.now()) {
    return of(cached.response.clone());
  }

  return next(req).pipe(
    tap(event => {
      if (event instanceof HttpResponse && event.status === 200) {
        cache.set(cacheKey, {
          response: event.clone(),
          expiry: Date.now() + TTL
        });
      }
    })
  );
};
