import { HttpInterceptorFn, HttpRequest, HttpHandlerFn, HttpErrorResponse } from '@angular/common/http';
import { inject, Injector } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { getOrCreateVisitorId } from './activity-tracker.service';
import { environment } from '../../environments/environment';

export const authInterceptor: HttpInterceptorFn = (
  req: HttpRequest<unknown>,
  next: HttpHandlerFn
) => {
  const injector = inject(Injector);
  const token = localStorage.getItem('access_token');
  const visitorId = getOrCreateVisitorId();

  const isApiUrl = req.url.startsWith(environment.apiUrl);

  let headersToSet: Record<string, string> = {};
  if (isApiUrl) {
    headersToSet['X-Visitor-Id'] = visitorId;
    if (token) {
      headersToSet['Authorization'] = `Bearer ${token}`;
    }
  }

  const authReq = isApiUrl ? req.clone({ setHeaders: headersToSet }) : req;

  return next(authReq).pipe(
    catchError((error: HttpErrorResponse) => {
      if (error.status === 401 && !req.url.includes('/api/token/')) {
        const authService = injector.get(AuthService);
        return authService.refreshToken().pipe(
          switchMap((tokens: { access: string; refresh?: string }) => {
            const retryReq = req.clone({
              setHeaders: {
                Authorization: `Bearer ${tokens.access}`,
                'X-Visitor-Id': visitorId
              }
            });
            return next(retryReq);
          }),
          catchError(refreshError => {
            authService.logout();
            return throwError(() => refreshError);
          })
        );
      }
      return throwError(() => error);
    })
  );
};
