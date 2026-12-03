"""统一错误码、AppError 与全局异常处理。"""

from fastapi import Request
from fastapi.responses import JSONResponse


class AppError(Exception):
    """带统一错误码的业务异常，响应中不包含堆栈或内部细节。"""

    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        self.code = code
        self.message = message
        self.status_code = status_code
        super().__init__(message)


async def app_error_handler(_: Request, exc: AppError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": exc.code, "message": exc.message}},
    )
