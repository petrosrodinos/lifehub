import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { ExpensePredictionsService } from './expense-predictions.service';

@Injectable()
export class ExpensePredictionsJobsService {
  private readonly logger = new Logger(ExpensePredictionsJobsService.name);
  private running = false;

  constructor(private readonly expensePredictionsService: ExpensePredictionsService) { }

  @Cron(CronExpression.EVERY_DAY_AT_3AM, { name: 'expense-predictions-recalculate' })
  async recalculateDaily() {
    if (this.running) {
      this.logger.warn('Previous expense predictions run still in progress, skipping');
      return;
    }
    this.running = true;
    try {
      await this.expensePredictionsService.recalculateAll();
    } finally {
      this.running = false;
    }
  }
}
