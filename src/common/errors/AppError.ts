import { IErrorDetail } from './ErrorDetail';

// erro de negocio padronizado; o ExceptionMiddleware converte em resposta HTTP
class AppError extends Error {
  public readonly success = false;
  public readonly status: number;
  public readonly errors: IErrorDetail[];

  constructor(error: IErrorDetail | IErrorDetail[], status?: number) {
    const errors = Array.isArray(error) ? error : [error];
    super(errors[0]?.detail ?? 'AppError');
    this.errors = errors;
    this.status = status ?? errors[0]?.status ?? 500;
  }

  toJSON() {
    return {
      success: this.success,
      status: this.status,
      timestamp: new Date().toISOString(),
      errors: this.errors,
    };
  }
}

export default AppError;
