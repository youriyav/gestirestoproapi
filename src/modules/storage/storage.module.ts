import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Restaurant } from '@modules/restaurants/entities/restaurant.entity';
import { MinioService } from './minio.service';
import { StorageController } from './storage.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  // Restaurant : lecture du logo du restaurant connecté (GET storage/restaurant-logo).
  imports: [ConfigModule, AuthModule, TypeOrmModule.forFeature([Restaurant])],
  controllers: [StorageController],
  providers: [MinioService],
  exports: [MinioService],
})
export class StorageModule {}
