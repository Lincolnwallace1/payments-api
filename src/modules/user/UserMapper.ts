import User from '@modules/user/infra/typeorm/entities/User';

export const toUserResponse = (user: User) => ({
  id: user.id,
  name: user.name,
  email: user.email,
  role: user.role,
  createdAt: user.createdAt,
});
