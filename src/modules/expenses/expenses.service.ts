import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, FindOptionsWhere, Repository } from 'typeorm';
import { Expense } from './entities/expense.entity';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { QueryExpensesDto } from './dto/query-expenses.dto';
import { TenantScopedBaseService } from '@shared/services/tenant-scoped-base.service';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';
import { clampClientTimestamp } from '@shared/utils/client-timestamp';

export interface PaginatedExpenses {
  data: Expense[];
  // totalAmount: sum over every expense matching the filters, not just this page.
  meta: { total: number; page: number; limit: number; totalPages: number; totalAmount: number };
}

@Injectable()
export class ExpensesService extends TenantScopedBaseService<Expense> {
  constructor(
    @InjectRepository(Expense)
    private readonly expenseRepository: Repository<Expense>,
    tenantContext: TenantContextService,
  ) {
    super(expenseRepository, tenantContext);
  }

  /**
   * Idempotent by clientId: the mobile offline queue may resend an expense
   * whose first response never came back — returning the existing row keeps
   * it from being counted twice.
   */
  async create(dto: CreateExpenseDto, cashierId: string): Promise<Expense> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();

    const existing = await this.expenseRepository.findOne({
      where: { restaurantId, clientId: dto.clientId },
    });
    if (existing) {
      return existing;
    }

    return this.saveScoped({
      clientId: dto.clientId,
      cashierId,
      amount: dto.amount,
      reason: dto.reason,
      spentAt: clampClientTimestamp(dto.spentAt),
    });
  }

  async findAll(query: QueryExpensesDto): Promise<PaginatedExpenses> {
    const { date, from, to, cashierId, page = 1, limit = 50 } = query;

    const where: FindOptionsWhere<Expense> = { ...this.scope() };
    if (cashierId) where.cashierId = cashierId;
    if (from && to) {
      // Bornes calculées par le téléphone dans son fuseau (comme sales/stats).
      where.spentAt = Between(new Date(from), new Date(to));
    } else if (date) {
      where.spentAt = Between(new Date(`${date}T00:00:00.000`), new Date(`${date}T23:59:59.999`));
    }

    const [data, total] = await this.expenseRepository.findAndCount({
      where,
      relations: ['cashier'],
      order: { spentAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    const totalAmount = await this.expenseRepository.sum('amount', where);

    return {
      data,
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
        totalAmount: totalAmount ?? 0,
      },
    };
  }

  async remove(id: string): Promise<void> {
    await this.softDeleteScoped(id);
  }

  /** Total and count of the restaurant's expenses over [from, to] — for the dashboard. */
  async sumForPeriod(from: Date, to: Date): Promise<{ total: number; count: number }> {
    const where: FindOptionsWhere<Expense> = { ...this.scope(), spentAt: Between(from, to) };
    const [total, count] = await Promise.all([
      this.expenseRepository.sum('amount', where),
      this.expenseRepository.count({ where }),
    ]);
    return { total: total ?? 0, count };
  }
}
