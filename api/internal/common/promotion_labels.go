package common

import db "pulse-api/db/generated"

func PromotionPlacementLabel(placement db.PromotionPlacement, language string) string {
	switch placement {
	case db.PromotionPlacementHomeBanner:
		return promotionLabel(language, "Banner pe pagina principală", "Home banner")
	case db.PromotionPlacementFeed:
		return promotionLabel(language, "Promovare standard", "Standard promotion")
	default:
		return promotionLabel(language, "Promovare", "Promotion")
	}
}

func PromotionPlanLabel(plan db.PromotionPlan, language string) string {
	switch plan {
	case db.PromotionPlanOneDay:
		return promotionLabel(language, "O zi", "One day")
	case db.PromotionPlanThuSat:
		return promotionLabel(language, "Joi – sâmbătă", "Thursday – Saturday")
	case db.PromotionPlanFullWeek:
		return promotionLabel(language, "Toată săptămâna", "Full week")
	default:
		return promotionLabel(language, "Plan de promovare", "Promotion plan")
	}
}

func promotionLabel(language, romanian, english string) string {
	if language == "en" {
		return english
	}
	return romanian
}
