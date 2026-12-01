package fikv.ariseth.configs;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "ariseth.dropbox")
public class DropboxProperties {
	private String appKey = "";

	private String appSecret = "";

	private String redirectUri = "http://localhost:8080/api/v1/integrations/dropbox/callback";

	private String rootPath = "/DropsyncFiles";

	private String frontendRedirect = "http://localhost:4200/settings";

	public String getAppKey() {
		return appKey;
	}

	public void setAppKey(String appKey) {
		this.appKey = appKey;
	}

	public String getAppSecret() {
		return appSecret;
	}

	public void setAppSecret(String appSecret) {
		this.appSecret = appSecret;
	}

	public String getRedirectUri() {
		return redirectUri;
	}

	public void setRedirectUri(String redirectUri) {
		this.redirectUri = redirectUri;
	}

	public String getRootPath() {
		return rootPath;
	}

	public void setRootPath(String rootPath) {
		this.rootPath = rootPath;
	}

	public String getFrontendRedirect() {
		return frontendRedirect;
	}

	public void setFrontendRedirect(String frontendRedirect) {
		this.frontendRedirect = frontendRedirect;
	}

	public boolean isConfigured() {
		return appKey != null && !appKey.isBlank() && appSecret != null && !appSecret.isBlank();
	}
}
