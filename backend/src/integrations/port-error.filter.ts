import {
  Catch,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import { PortError } from './ports/common.js';

/**
 * The answer when an external system fails and nothing closer to the call handled it. Features
 * should catch the other error codes themselves, where they can tell the patient what happened.
 */
@Catch(PortError)
export class PortErrorFilter implements ExceptionFilter<PortError> {
  private readonly logger = new Logger(PortErrorFilter.name);

  catch(error: PortError, host: ArgumentsHost): void {
    this.logger.error({ err: error, code: error.code }, 'External system call failed');
    host.switchToHttp().getResponse<Response>().status(HttpStatus.SERVICE_UNAVAILABLE).json({
      code: 'HOSPITAL_UNAVAILABLE',
      message: 'The hospital system is not available right now. Try again in a few minutes.',
    });
  }
}
