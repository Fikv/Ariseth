package fikv.ariseth.services;

public record DropboxAppCreds(
		String appKey,
		String appSecret,
		String redirectUri,
		String rootPath,
		String frontendRedirect,
		String source
) {
	public boolean isConfigured() {
		return appKey != null && !appKey.isBlank() && appSecret != null && !appSecret.isBlank();
	}
}
