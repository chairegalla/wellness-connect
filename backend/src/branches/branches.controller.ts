import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/public.decorator.js';
import { SchedulingPort, type Branch } from '../integrations/ports/scheduling.port.js';

@Controller('branches')
export class BranchesController {
  constructor(private readonly scheduling: SchedulingPort) {}

  /** Public, because a new patient chooses a branch while registering. */
  @Public()
  @Get()
  list(): Promise<Branch[]> {
    return this.scheduling.listBranches();
  }
}
