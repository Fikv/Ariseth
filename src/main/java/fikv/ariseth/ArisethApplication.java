package fikv.ariseth;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.scheduling.annotation.EnableScheduling;

import fikv.ariseth.configs.DropboxProperties;

@SpringBootApplication
@EnableScheduling
@EnableConfigurationProperties(DropboxProperties.class)
public class ArisethApplication {

	public static void main(String[] args) {
		SpringApplication.run(ArisethApplication.class, args);
	}

}
