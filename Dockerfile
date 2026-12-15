# syntax=docker/dockerfile:1.7

FROM gradle:8.10-jdk21-alpine AS build
WORKDIR /workspace

COPY --chown=gradle:gradle settings.gradle build.gradle ./
COPY --chown=gradle:gradle gradle ./gradle
RUN --mount=type=cache,target=/home/gradle/.gradle/caches \
    gradle --no-daemon dependencies || true

COPY --chown=gradle:gradle src ./src
RUN --mount=type=cache,target=/home/gradle/.gradle/caches \
    gradle --no-daemon clean bootJar -x test

FROM eclipse-temurin:21-jre AS runtime
WORKDIR /app

# /opt/ariseth/modules: module packages (docs/modules/), usually a read-only bind mount.
# Module backends run as `java -jar` with this image's JRE 21, as the spring user.
RUN groupadd --system spring \
 && useradd --system --gid spring --home /app spring \
 && mkdir -p /opt/ariseth/modules \
 && chown -R spring:spring /app /opt/ariseth/modules
USER spring

COPY --from=build --chown=spring:spring /workspace/build/libs/*.jar /app/app.jar

ENV JAVA_OPTS=""
ENV SERVER_PORT=8080
EXPOSE 8080

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=10 \
  CMD bash -c '</dev/tcp/127.0.0.1/${SERVER_PORT:-8080}' || exit 1

ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/app.jar"]
