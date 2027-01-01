import { PartialType } from '@nestjs/swagger';
import { CreateServingMeasureDto } from './create-serving-measure.dto';

export class UpdateServingMeasureDto extends PartialType(CreateServingMeasureDto) {}
