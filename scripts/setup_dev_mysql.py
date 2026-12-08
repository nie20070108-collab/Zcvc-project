#!/usr/bin/env python3
"""Create only this project's local development database and account.

Run inside Ubuntu WSL from an interactive terminal. Never run against production.
DDL is not transactional: if setup fails after creation, no automatic deletion
is attempted. Inspect the error and existing resources before retrying.
"""
from getpass import getpass
from pathlib import Path
import os
import secrets
import subprocess
import sys

DATABASE = "zcvc_quiz_dev"
ACCOUNT = "zcvc_quiz_dev"
PROJECT = Path(__file__).resolve().parent.parent
ENV_FILE = PROJECT / ".env"


def main():
    if ENV_FILE.exists():
        raise RuntimeError("项目 .env 已存在，为避免覆盖已停止；请先检查现有配置。")
    admin_password = getpass("MySQL root 密码（不会显示或保存）：")
    env = os.environ.copy()
    env["MYSQL_PWD"] = admin_password
    args = ["mysql", "--user=root", "--batch", "--skip-column-names"]

    def mysql(sql):
        result = subprocess.run(args, input=sql, text=True, capture_output=True, env=env)
        if result.returncode:
            raise RuntimeError("MySQL 操作失败，请检查 root 密码和连接；如发生部分创建，请先检查数据库和账号。")
        return result.stdout.strip()

    exists = mysql("SELECT EXISTS(SELECT 1 FROM information_schema.schemata WHERE schema_name='zcvc_quiz_dev'), EXISTS(SELECT 1 FROM mysql.user WHERE user='zcvc_quiz_dev');")
    if exists.split() != ["0", "0"]:
        raise RuntimeError("同名数据库或账号已经存在；未做任何修改，请先人工检查。")

    app_password = secrets.token_hex(24)
    # Reserve the local configuration before database writes. An existing file
    # always wins; never overwrite one created concurrently.
    encryption_key = secrets.token_hex(32)
    hmac_key = secrets.token_hex(32)
    content = f'DATABASE_URL="mysql://{ACCOUNT}:{app_password}@127.0.0.1:3306/{DATABASE}?allowPublicKeyRetrieval=true"\nPORT=3000\nQUIZ_ENCRYPTION_KEY={encryption_key}\nQUIZ_HMAC_KEY={hmac_key}\n'
    try:
        fd = os.open(str(ENV_FILE), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write(content)
    except OSError as exc:
        raise RuntimeError("无法创建项目 .env；未修改数据库。") from exc

    sql = (
        "CREATE DATABASE `zcvc_quiz_dev` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;\n"
        f"CREATE USER 'zcvc_quiz_dev'@'localhost' IDENTIFIED BY '{app_password}';\n"
        "GRANT ALL PRIVILEGES ON `zcvc_quiz_dev`.* TO 'zcvc_quiz_dev'@'localhost';\n"
    )
    try:
        mysql(sql)
    except RuntimeError as exc:
        raise RuntimeError("数据库初始化未完成。项目 .env 已创建；MySQL DDL 可能已部分执行。不要重复运行，请反馈此消息以便安全排查。") from exc
    print("已创建独立开发数据库、专用本机账号和项目 .env。")
    print("尚未执行数据库迁移；账号权限仅作用于 zcvc_quiz_dev。")


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, KeyboardInterrupt) as exc:
        print(f"初始化停止：{exc}", file=sys.stderr)
        sys.exit(1)
