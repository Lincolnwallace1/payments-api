import { Request, Response } from 'express';
import AppContainer from '@common/container';
import { parse } from '@common/infra/http/helpers/parse';
import { toUserResponse } from '@modules/user/UserMapper';
import { RegisterSchema, RegisterService } from '@modules/auth/useCases/Register';
import { LoginSchema, LoginService } from '@modules/auth/useCases/Login';

class AuthController {
  async register(req: Request, res: Response) {
    const data = await parse(RegisterSchema.parseAsync(req.body));
    const user = await AppContainer.get(RegisterService).execute({ data });
    res.status(201).json(toUserResponse(user));
  }

  async login(req: Request, res: Response) {
    const data = await parse(LoginSchema.parseAsync(req.body));
    const token = await AppContainer.get(LoginService).execute({ data });
    res.status(200).json(token);
  }
}

export default AuthController;
