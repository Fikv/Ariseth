package fikv.ariseth.repositories;

import java.time.LocalDate;
import java.util.Optional;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.rest.core.annotation.RepositoryRestResource;

import fikv.ariseth.entities.DayPlanner;
import fikv.ariseth.entities.User;

@RepositoryRestResource(exported = false)
public interface DayPlannerRepository extends JpaRepository<DayPlanner, Long> {

	Optional<DayPlanner> findByUserAndPlanDate(User user, LocalDate planDate);
}
