import { Controller, Get } from '@nestjs/common';
import { OpenScheduleService } from '../app-config/open-schedule.service.js';
import { Public } from '../auth/public.decorator.js';
import type { Branch } from '../integrations/ports/scheduling.port.js';

@Controller('branches')
export class BranchesController {
  constructor(private readonly schedule: OpenScheduleService) {}

  /** Public, because a new patient chooses a branch while registering. */
  @Public()
  @Get()
  list(): Promise<Branch[]> {
    return this.schedule.listBranches();
  }
}
