import { User } from '../../modules/users/users.entity';
import { PermissionGrid } from '../permissions/permissions';

export interface LoginResponse {
  access_token: string;
  refresh_token: string;
  user: Partial<User> & { permissions?: PermissionGrid };
  restaurant: {
    id: string;
    name: string;
    address: string | null;
    phone: string | null;
    logoUrl: string | null;
  } | null;
}
