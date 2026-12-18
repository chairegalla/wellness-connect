import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Module, type DynamicModule } from '@nestjs/common';
import { trace } from '@opentelemetry/api';
import { LoggerModule } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import type { Options } from 'pino-http';
import { redactLogLine } from './redact.js';

function loggerOptions(): Options {
  return {
    level: process.env.LOG_LEVEL || 'info',
    // Runs on the finished line, so it covers messages, errors and nested data alike.
    hooks: { streamWrite: redactLogLine },
    // Links each log line to its trace. Empty when telemetry is off.
    mixin: () => {
      const context = trace.getActiveSpan()?.spanContext();
      return context ? { traceId: context.traceId, spanId: context.spanId } : {};
    },
    // Always a new ID: one sent by the client could be used to forge or confuse log entries.
    genReqId: (_req: IncomingMessage, res: ServerResponse) => {
      const id = randomUUID();
      res.setHeader('x-request-id', id);
      return id;
    },
    // Headers, query strings and bodies can hold tokens and health data, so they are left out.
    serializers: {
      req: (req: { id: string; method: string; url: string }) => ({
        id: req.id,
        method: req.method,
        path: req.url.split('?')[0],
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
    customLogLevel: (_req, res, error) => {
      if (error || res.statusCode >= 500) return 'error';
      return res.statusCode >= 400 ? 'warn' : 'info';
    },
    autoLogging: { ignore: (req) => req.url === '/health' },
  };
}

/** Structured JSON logs with health and personal data removed (design decisions 10 and 18). */
@Module({})
export class LoggingModule {
  /** `destination` replaces standard output in tests. */
  static forRoot(destination?: DestinationStream): DynamicModule {
    const options = loggerOptions();
    return {
      module: LoggingModule,
      imports: [LoggerModule.forRoot({ pinoHttp: destination ? [options, destination] : options })],
      exports: [LoggerModule],
    };
  }
}
