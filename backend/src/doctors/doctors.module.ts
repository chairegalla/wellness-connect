import { Module } from '@nestjs/common';
import { DoctorDirectoryService } from './doctor-directory.service.js';
import { DoctorsController } from './doctors.controller.js';

@Module({ controllers: [DoctorsController], providers: [DoctorDirectoryService] })
export class DoctorsModule {}
