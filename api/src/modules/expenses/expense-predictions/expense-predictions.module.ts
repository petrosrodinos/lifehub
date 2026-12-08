import { Module } from '@nestjs/common';
import { PrismaModule } from '@/core/databases/prisma/prisma.module';
import { ExpensePredictionsController } from './expense-predictions.controller';
import { ExpensePredictionsService } from './expense-predictions.service';
import { ExpensePredictionsJobsService } from './expense-predictions-jobs.service';

@Module({
  imports: [PrismaModule],
  controllers: [ExpensePredictionsController],
  providers: [ExpensePredictionsService, ExpensePredictionsJobsService],
  exports: [ExpensePredictionsService],
})
export class ExpensePredictionsModule { }
