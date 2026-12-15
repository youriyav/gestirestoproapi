import {
  Controller,
  Get,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Restaurant } from '@modules/restaurants/entities/restaurant.entity';
import { ApiTags, ApiOperation, ApiResponse, ApiQuery, ApiBearerAuth } from '@nestjs/swagger';
import { MinioService } from './minio.service';
import { JwtAuthGuard } from '@modules/auth/guards/jwt-auth.guard';
import { ApiResponse as SharedApiResponse } from '@shared/types';
import { TenantContextService } from '@shared/tenant-context/tenant-context.service';

@ApiTags('Storage')
@Controller('storage')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class StorageController {
  constructor(
    private readonly minioService: MinioService,
    private readonly tenantContext: TenantContextService,
    @InjectRepository(Restaurant)
    private readonly restaurantRepository: Repository<Restaurant>,
  ) {}

  /**
   * Logo du restaurant de l'utilisateur connecté, servi par l'API : le mobile
   * l'imprime en tête du ticket client. Passer par l'API évite de dépendre de
   * l'URL MinIO enregistrée (ex. http://localhost:9000/…, injoignable depuis
   * un téléphone).
   * GET /storage/restaurant-logo
   */
  @Get('restaurant-logo')
  @ApiOperation({ summary: 'Logo du restaurant connecté (image)' })
  @ApiResponse({ status: 200, description: 'Image du logo' })
  @ApiResponse({ status: 404, description: "Le restaurant n'a pas de logo" })
  async getRestaurantLogo(): Promise<StreamableFile> {
    const restaurantId = this.tenantContext.getRestaurantIdOrThrow();
    const restaurant = await this.restaurantRepository.findOne({
      where: { id: restaurantId },
      select: { id: true, logoObjectKey: true },
    });
    if (!restaurant?.logoObjectKey) {
      throw new NotFoundException({
        code: 'LOGO_NOT_FOUND',
        message: "Ce restaurant n'a pas de logo",
      });
    }
    const stream = await this.minioService.getFile(restaurantId, restaurant.logoObjectKey);
    return new StreamableFile(stream);
  }

  /**
   * Get presigned URL for file download
   * GET /storage/presigned-url
   */
  @Get('presigned-url')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Obtenir une URL signee pour telecharger un fichier',
    description:
      "Genere une URL signee temporaire pour telecharger un fichier depuis MinIO. L'URL expire apres la duree specifiee.",
  })
  @ApiQuery({
    name: 'objectKey',
    type: String,
    required: true,
    description: "Cle de l'objet (chemin du fichier dans le bucket)",
    example: 'uploads/1234567890-123456789.pdf',
  })
  @ApiQuery({
    name: 'expiry',
    type: Number,
    required: false,
    description: "Duree d'expiration en secondes (defaut: 7 jours = 604800)",
    example: 3600,
  })
  @ApiResponse({
    status: 200,
    description: 'URL signee generee avec succes',
  })
  @ApiResponse({
    status: 400,
    description: 'Parametres invalides (objectKey manquant)',
  })
  @ApiResponse({
    status: 401,
    description: 'Non authentifie',
  })
  async getPresignedUrl(
    @Query('objectKey') objectKey: string,
    @Query('expiry') expiry?: string,
  ): Promise<
    SharedApiResponse<{
      url: string;
      objectKey: string;
      expiry: number;
    }>
  > {
    if (!objectKey) {
      throw new BadRequestException({
        code: 'MISSING_OBJECT_KEY',
        message: 'Le parametre objectKey est requis',
      });
    }

    // Parse expiry (default: 7 days in seconds)
    const expirySeconds = expiry ? parseInt(expiry, 10) : 7 * 24 * 60 * 60;

    if (isNaN(expirySeconds) || expirySeconds <= 0) {
      throw new BadRequestException({
        code: 'INVALID_EXPIRY',
        message: 'Le parametre expiry doit etre un nombre positif',
      });
    }

    // Maximum expiry: 7 days
    const maxExpiry = 7 * 24 * 60 * 60;
    const finalExpiry = Math.min(expirySeconds, maxExpiry);

    const url = await this.minioService.getPresignedUrl(
      this.tenantContext.getRestaurantIdOrThrow(),
      objectKey,
      finalExpiry,
    );

    return {
      success: true,
      data: {
        url,
        objectKey,
        expiry: finalExpiry,
      },
    };
  }

  /**
   * Get presigned URL for file upload
   * GET /storage/presigned-upload-url
   */
  @Get('presigned-upload-url')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Obtenir une URL signee pour uploader un fichier',
    description:
      "Genere une URL signee temporaire pour uploader un fichier vers MinIO. L'URL expire apres la duree specifiee.",
  })
  @ApiQuery({
    name: 'objectKey',
    type: String,
    required: true,
    description: "Cle de l'objet (chemin ou le fichier sera stocke)",
    example: 'uploads/new-file.pdf',
  })
  @ApiQuery({
    name: 'expiry',
    type: Number,
    required: false,
    description: "Duree d'expiration en secondes (defaut: 1 heure = 3600)",
    example: 3600,
  })
  @ApiResponse({
    status: 200,
    description: 'URL signee generee avec succes',
  })
  @ApiResponse({
    status: 400,
    description: 'Parametres invalides (objectKey manquant)',
  })
  @ApiResponse({
    status: 401,
    description: 'Non authentifie',
  })
  async getPresignedUploadUrl(
    @Query('objectKey') objectKey: string,
    @Query('expiry') expiry?: string,
  ): Promise<
    SharedApiResponse<{
      url: string;
      objectKey: string;
      expiry: number;
    }>
  > {
    if (!objectKey) {
      throw new BadRequestException({
        code: 'MISSING_OBJECT_KEY',
        message: 'Le parametre objectKey est requis',
      });
    }

    // Parse expiry (default: 1 hour in seconds)
    const expirySeconds = expiry ? parseInt(expiry, 10) : 60 * 60;

    if (isNaN(expirySeconds) || expirySeconds <= 0) {
      throw new BadRequestException({
        code: 'INVALID_EXPIRY',
        message: 'Le parametre expiry doit etre un nombre positif',
      });
    }

    // Maximum expiry: 24 hours for uploads
    const maxExpiry = 24 * 60 * 60;
    const finalExpiry = Math.min(expirySeconds, maxExpiry);

    const url = await this.minioService.getPresignedPutUrl(
      this.tenantContext.getRestaurantIdOrThrow(),
      objectKey,
      finalExpiry,
    );

    return {
      success: true,
      data: {
        url,
        objectKey,
        expiry: finalExpiry,
      },
    };
  }
}
