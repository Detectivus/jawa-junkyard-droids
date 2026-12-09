# Развёртывание на сервере

## 1. Проверить сервер (по SSH)

```bash
uname -a                         # ОС и архитектура
docker --version                 # установлен ли Docker
docker compose version           # есть ли compose
groups                           # есть ли пользователь в группе docker (или нужен sudo)
git --version
ss -tlnp | grep -E ':80 |:8080 ' # заняты ли порты 80 и 8080
```

Если Docker не установлен, а права есть (Ubuntu/Debian):

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER    # после этого перелогиниться
```

## 2. Первый запуск

```bash
git clone https://github.com/<логин>/jawa-junkyard-droids.git
cd jawa-junkyard-droids
echo "PORT=8080" > .env          # нужный порт, если 8080 занят
docker compose up --build -d
```

Игра будет доступна по адресу `http://<адрес-сервера>:<PORT>`.

## 3. Обновление после `git push`

```bash
cd jawa-junkyard-droids
git pull
docker compose up --build -d
```

## Полезное

```bash
docker compose ps        # статус
docker compose logs -f   # логи
docker compose down      # остановить
```
