import { Controller, Get, HttpCode, HttpStatus, Post, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { JwtGuard } from '@/shared/guards/jwt.guard';
import { CurrentUser } from '@/shared/decorators/current-user.decorator';
import { ZodValidationPipe } from '@/shared/pipes/zod.validation.pipe';
import { ExpensePredictionsService } from './expense-predictions.service';
import { ExpensePredictionsQuerySchema, ExpensePredictionsQueryType } from './schemas/expense-predictions-query.schema';

@ApiTags('Expense Predictions')
@ApiBearerAuth()
@Controller('expense-predictions')
@UseGuards(JwtGuard)
export class ExpensePredictionsController {
  constructor(private readonly expensePredictionsService: ExpensePredictionsService) { }

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get predicted upcoming expenses by category / subcategory' })
  @ApiResponse({ status: 200, description: 'Predictions retrieved successfully' })
  findAll(
    @CurrentUser('user_uuid') user_uuid: string,
    @Query(new ZodValidationPipe(ExpensePredictionsQuerySchema)) query: ExpensePredictionsQueryType,
  ) {
    return this.expensePredictionsService.findAll(user_uuid, query);
  }

  @Post('recalculate')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Recalculate expense predictions for the current user' })
  @ApiResponse({ status: 200, description: 'Predictions recalculated successfully' })
  recalculate(@CurrentUser('user_uuid') user_uuid: string) {
    return this.expensePredictionsService.recalculate(user_uuid);
  }
}
