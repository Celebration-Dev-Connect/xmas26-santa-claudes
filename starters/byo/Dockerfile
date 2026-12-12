# Bring your own stack. Replace this file with one for your language/framework.
#
# The Launchpad has exactly ONE rule for your app:
#   → Build ONE container from this Dockerfile (at the repo root) that serves HTTP on the port in
#     the PORT environment variable (the Launchpad sets PORT=8080). "/" must answer 200; that's
#     the health check.
#
# Good to know:
#   • One container per team. Your pages and your API come from the same app.
#   • A database is provided: your app gets DATABASE_URL (Postgres) when deployed. Your first
#     deploy creates your team's database; there's nothing to set up. Don't run your own
#     database container; docker-compose files are ignored.
#   • Secrets: add a GitHub repo secret named APP_SOMETHING; your app reads SOMETHING.
#   • DevConnect members can view logs. Keep secrets and personal data out of logs.
#
# Examples of the last line for other stacks (use ${PORT}, not a fixed number):
#   Go:      CMD ["./server"]          # and read os.Getenv("PORT") in main.go
#   .NET:    ENV ASPNETCORE_URLS=http://+:8080
#   Ruby:    CMD bundle exec puma -p ${PORT}
#   Java:    CMD java -Dserver.port=${PORT} -jar app.jar
#
# This sample just serves the files in public/ so you can deploy before writing any code.

FROM busybox:1.37
WORKDIR /www
COPY public/ ./
ENV PORT=8080
EXPOSE 8080
# httpd -f: stay in the foreground; -p: listen on $PORT
CMD ["sh", "-c", "httpd -f -v -p ${PORT} -h /www"]
