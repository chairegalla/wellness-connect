import { readFileSync } from 'node:fs';
import { Controller, Get, Header } from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';

/** Nothing from anywhere else, and no other page may show this one inside itself. */
const POLICY = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const read = (name: string) =>
  readFileSync(new URL(`./doctor-page/${name}`, import.meta.url), 'utf8');
const PAGE = read('page.html');
const SCRIPT = read('page.js');
const STYLE = read('page.css');

/** Outside `/v1`, like `/health`: these are addresses for a browser. */
export const DOCTOR_PAGE_PATHS = ['doctor-visit', 'doctor-visit/page.js', 'doctor-visit/page.css'];

/**
 * The web page behind the link that a doctor gets for a video consultation (`DOCTOR_VISIT_URL`).
 * It is the same for everyone: it gets the patient from `/v1/doctor-visits` with the key.
 */
@Controller('doctor-visit')
@Public()
export class DoctorPageController {
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Content-Security-Policy', POLICY)
  @Header('Referrer-Policy', 'no-referrer')
  @Header('X-Content-Type-Options', 'nosniff')
  page(): string {
    return PAGE;
  }

  @Get('page.js')
  @Header('Content-Type', 'text/javascript; charset=utf-8')
  @Header('X-Content-Type-Options', 'nosniff')
  script(): string {
    return SCRIPT;
  }

  @Get('page.css')
  @Header('Content-Type', 'text/css; charset=utf-8')
  @Header('X-Content-Type-Options', 'nosniff')
  style(): string {
    return STYLE;
  }
}
