import { Request, Response } from "express";
import { MySQL } from "../config/db";
import { send } from "../utils/helper";
import { ResultSetHeader } from "mysql2";
import axios from "axios";
import sharp from "sharp";
import { Agent } from "https";
import { cache } from "../utils/cache";

const db = new MySQL({
  host: "192.168.10.10",
  user: "oamsun",
  password: "Oams@UN",
  database: "oams-un",
});
const agent = new Agent({ rejectUnauthorized: false });

interface SiteImages extends ResultSetHeader {
  image: string;
}

export const UnisController = {
  async getAvailableSites(_: Request, res: Response) {
    const rows = await db.select(`SELECT 
    structure,
    site,
    category,
    product,
    client,
    address,
    date_from,
    CASE
        WHEN
            addendum_type = 5
                OR special_instruction LIKE '%preterm%'
                OR special_instruction LIKE '%pre-term%'
        THEN
            effectivity_date
        ELSE end_date
    END AS end_date,
    net_contract_amount,
    payment_term_id,
    CASE
        WHEN
            addendum_type = 5
                OR special_instruction LIKE '%preterm%'
                OR special_instruction LIKE '%pre-term%'
        THEN
            ABS(DATEDIFF(DATE(NOW()), DATE(effectivity_date)))
        WHEN DATE(end_date) < DATE(NOW()) THEN ABS(DATEDIFF(DATE(NOW()), DATE(end_date)))
        ELSE NULL
    END AS days_vacant,
    CASE
        WHEN
            addendum_type = 5
                OR special_instruction LIKE '%preterm%'
                OR special_instruction LIKE '%pre-term%'
        THEN
            NULL
        WHEN DATEDIFF(DATE(end_date), DATE(NOW())) >= 0 THEN DATEDIFF(DATE(end_date), DATE(NOW()))
        ELSE NULL
    END AS remaining_days
FROM
    (SELECT 
        A.*,
            COALESCE(C.contract_amount, B.net_contract_amount) AS net_contract_amount,
            B.payment_term_id,
            C.date_from AS lease_date_from,
            C.date_to AS lease_date_to
    FROM
        (SELECT 
        A.*, MAX(B.lease_contract_id) AS lease_contract_id
    FROM
        (SELECT 
        A.*,
            B.structure_id,
            B.segment_id,
            C.division_id,
            E.contract_id,
            C.structure_code AS structure,
            CONCAT(C.structure_code, '-', D.facing_no, D.transformation, LPAD(D.segment, 2, '0')) AS site,
            F.category,
            E.contract_no,
            B.product,
            G.customer_name AS 'client',
            C.address,
            B.date_from,
            B.date_to AS end_date,
            C.date_created,
            B.addendum_type,
            E.special_instruction,
            B.effectivity_date
    FROM
        (SELECT 
        MAX(A.contract_structure_id) AS contract_structure_id
    FROM
        hd_contract_structure A
    JOIN hd_contract B ON A.contract_id = B.contract_id
    JOIN hd_structure C ON A.structure_id = C.structure_id
    JOIN hd_structure_segment D ON A.segment_id = D.segment_id
    WHERE
        A.void = 0
            AND A.material_availability IS NOT NULL
            AND A.addendum_type NOT IN (1,5)
            AND C.status_id = 1
            AND C.deleted = 0
            AND D.status_id = 1
            AND D.deleted = 0
            AND D.transformed = 0
            AND C.product_division_id IN (1 , 49)
            AND B.contract_status_id NOT IN (0,1,2,4,5,6)
            AND B.renewal_contract_id = 0
            AND A.contract_structure_id_reference = 0
    GROUP BY A.segment_id
    ORDER BY A.structure_id ASC , A.segment_id ASC) A
    JOIN hd_contract_structure B ON A.contract_structure_id = B.contract_structure_id
    JOIN hd_structure C ON B.structure_id = C.structure_id
    JOIN hd_structure_segment D ON B.segment_id = D.segment_id
    JOIN hd_contract E ON B.contract_id = E.contract_id
    JOIN hd_structure_category F ON C.category_id = F.category_id
    JOIN hd_customer G ON E.customer_id = G.customer_id) A
    LEFT JOIN (SELECT 
        MAX(A.lease_contract_id) AS lease_contract_id,
            A.lease_contract_code,
            MAX(B.structure_id) AS structure_id,
            C.contract_amount AS net_contract_amount,
            C.date_from,
            C.date_to AS end_date
    FROM
        hd_lease_contract A
    JOIN hd_structure B ON A.structure_id = B.structure_id
    LEFT JOIN hd_lease_payment_detail C ON A.lease_contract_id = C.lease_contract_id
    WHERE
        B.product_division_id IN (1 , 49)
            AND B.status_id = 1
            AND B.deleted = 0
    GROUP BY B.structure_id) B ON A.structure_id = B.structure_id
    GROUP BY segment_id) A
    LEFT JOIN hd_lease_contract B ON A.lease_contract_id = B.lease_contract_id
	LEFT JOIN hd_lease_payment_detail C
		ON A.lease_contract_id = C.lease_contract_id
		AND CURDATE() BETWEEN C.date_from AND C.date_to
		AND NOT EXISTS (
			SELECT 1
			FROM hd_lease_payment_detail X
			WHERE X.replace_id = C.payment_detail_id
		)
UNION ALL SELECT 
        NULL AS contract_structure_id,
            B.structure_id,
            C.segment_id,
            B.division_id,
            NULL AS contract_id,
            B.structure_code AS structure,
            CONCAT(B.structure_code, '-', C.facing_no, C.transformation, LPAD(C.segment, 2, '0')) AS site,
            D.category,
            NULL AS contract_no,
            NULL AS product,
            NULL AS 'client',
            B.address,
            NULL AS date_to,
            NULL AS date_from,
            B.date_created,
            F.addendum_type,
            NULL AS special_instruction,
            E.lease_contract_id,
            E.net_contract_amount,
            E.payment_term_id,
            E.date_from AS lease_date_from,
            E.date_to AS lease_date_to,
            NULL AS effectivity_date
    FROM
        (SELECT 
        A.structure_id,
            MAX(B.lease_contract_id) AS lease_contract_id
    FROM
        hd_structure A
    LEFT JOIN hd_lease_contract B ON A.structure_id = B.structure_id
    GROUP BY structure_id) A
    JOIN hd_structure B ON A.structure_id = B.structure_id
    JOIN hd_structure_segment C ON A.structure_id = C.structure_id
    JOIN hd_structure_category D ON B.category_id = D.category_id
    LEFT JOIN hd_lease_contract E ON A.lease_contract_id = E.lease_contract_id
    LEFT JOIN hd_contract_structure F ON B.structure_id = F.structure_id
        AND C.segment_id = F.segment_id
    WHERE
        F.contract_structure_id IS NULL
            AND B.status_id = 1
            AND C.status_id = 1
            AND B.deleted = 0
            AND C.deleted = 0
            AND B.product_division_id IN (1 , 49)
            AND C.transformed = 0
    GROUP BY C.segment_id) sites
ORDER BY division_id ASC , structure ASC , site ASC`);
    send(res).ok(rows);
  },

  async getSiteRentals(_: Request, res: Response) {
    const rows = await cache.remember(
      "site-rentals",
      24 * 60 * 60 * 1000,
      async () => {
        return await db.select(`SELECT s.structure_code, CONCAT(s.structure_code, '-', ss.facing_no, ss.transformation, LPAD(ss.segment, 2, '0')) as site_code, A.net_contract_amount, A.payment_term_id FROM (
          SELECT lc2.lease_contract_id, lc2.structure_id, lpd.date_from, lpd.date_to, COALESCE(lpd.contract_amount, lc3.net_contract_amount) AS net_contract_amount, lc3.payment_term_id FROM (
          SELECT MAX(lc.lease_contract_id) AS lease_contract_id, lc1.structure_id FROM hd_lease_contract lc JOIN (
          SELECT s.structure_id, MAX(lc.date_to) as date_to 
          FROM hd_lease_contract lc 
          JOIN hd_structure s ON lc.structure_id = s.structure_id 
          WHERE lc.contract_status_id IN (0,3,9) 
          AND s.status_id = 1 
          AND s.deleted = 0 
          AND s.product_division_id IN (1,49) 
          AND (addendum_lease_contract_id IS NULL OR addendum_lease_contract_id = 0)
          GROUP BY s.structure_id
          ) lc1 ON lc1.structure_id = lc.structure_id AND lc1.date_to = lc.date_to
          GROUP BY lc1.structure_id) AS lc2
          JOIN hd_lease_contract AS lc3 ON lc2.lease_contract_id = lc3.lease_contract_id
          LEFT JOIN hd_lease_payment_detail lpd ON lpd.lease_contract_id = lc2.lease_contract_id AND NOW() BETWEEN lpd.date_from AND lpd.date_to) A
          JOIN hd_structure s ON s.structure_id = A.structure_id
          JOIN hd_structure_segment ss ON s.structure_id = ss.structure_id GROUP BY ss.segment_id;
              `);
      },
    );

    send(res).ok(rows);
  },
  async getLatestSites(req: Request, res: Response) {
    const response = await db.select(
      `SELECT * FROM(
SELECT s.structure_id, s.structure_code, COALESCE(CONCAT(s.structure_code, '-', ss.facing_no, ss.transformation, LPAD(ss.segment,2,'0')),CONCAT(s.structure_code,'-','XXXXX')) as site_code, ac.city_name as city, ad.division_name as region, s.address, ss.latitude, ss.longitude, sc.category as site_owner, CONCAT(ss.height," x ", ss.width) as size, s.vicinity_population, s.traffic_count,CONCAT(ss.facing, ' (',ss.segment_description,')') as board_facing, s.traffic as bound, COALESCE(COALESCE(ss.date_modified, s.date_created), ss.date_created) as date_created FROM hd_structure s 
LEFT JOIN hd_structure_segment ss ON s.structure_id = ss.structure_id 
LEFT JOIN hd_structure_status st ON s.status_id = st.status_id 
JOIN hd_ad_city ac ON s.city_id = ac.city_id
JOIN hd_ad_division ad ON s.division_id = ad.division_id
JOIN hd_structure_category sc ON s.category_id = sc.category_id
WHERE s.product_division_id = 1 AND (ss.transformed = 0 OR ss.transformed IS NULL) AND (s.status_id IN (1,2,8) OR ss.status_id IN (1,2,8)) ORDER BY s.structure_id DESC ) A WHERE DATE(date_created) >= CURDATE() - INTERVAL 9 MONTH ORDER BY date_created DESC`,
      [],
    );

    send(res).ok(response);
  },

  async getSiteImages(req: Request, res: Response) {
    const site = req.params.site;

    if (!site) return send(res).error("No site code found.");

    const imageLinks = await cache.remember(
      `site-images:${site}`,
      30 * 60 * 1000, // 30 minutes
      async () => {
        let [structure, segment] = site.split("-");

        if (!structure) throw new Error("No site code found.");

        segment = structure === "3D" ? undefined : segment;

        let query =
          "SELECT s.structure_id, s.structure_code, CONCAT(ss.facing_no, ss.transformation, LPAD(ss.segment,2,'0')) as segment_code, COALESCE(ss.image,s.image) as image FROM hd_structure s LEFT JOIN hd_structure_segment ss ON ss.structure_id = s.structure_id AND ss.deleted = 0 WHERE s.structure_code";

        query += segment === undefined ? " LIKE ?" : " = ?";

        query = `SELECT image FROM (${query}) A`;

        const params = [structure];

        if (segment) {
          query += " WHERE segment_code = ?";
          params.push(segment);
        }

        const [imageIDs] = await db.select<SiteImages>(query, params);

        if (!imageIDs?.image) return [];

        const IDs = imageIDs.image
          .split(",")
          .map((id) => id.trim())
          .filter(Boolean);

        if (IDs.length === 0) return [];

        const placeholders = IDs.map(() => "?").join(",");

        return await db.select(
          `SELECT *
                 FROM hd_file_upload
                 WHERE upload_id IN (${placeholders})
                 AND upload_path NOT LIKE ?
                 ORDER BY date_uploaded`,
          [...IDs, `${structure}%`],
        );
      },
    );

    if (imageLinks.length === 0) {
      return send(res).error("No images found for " + site, 204);
    }

    send(res).ok(imageLinks);
  },

  async getImageThumbnail(req: Request, res: Response) {
    const id = req.params.id;

    if (!id) send(res).error("No id found.");

    try {
      res.setHeader(
        "Access-Control-Expose-Headers",
        "X-Image-Width, X-Image-Height, X-Orientation",
      );
      const imageBuffer = await cache.remember(
        `image:${id}`,
        24 * 60 * 60 * 1000,
        async () => {
          const [dbImage] = await db.select<{ upload_path: string }>(
            "SELECT upload_path FROM hd_file_upload WHERE upload_id = ?",
            [id],
          );

          if (!dbImage) throw new Error("Image not found");

          const path = dbImage.upload_path;
          const filePath = `https://192.168.10.10/unis/${path}`;

          const response = await axios.get(filePath, {
            responseType: "arraybuffer",
            httpsAgent: agent,
          });
          const buffer = Buffer.from(response.data);

          const image = sharp(buffer);
          const metadata = await image.metadata();

          const outputBuffer = await image
            .resize({
              width: 800,
              height: 450,
              fit: "cover",
              withoutEnlargement: true,
            })
            .rotate()
            .webp({ quality: 65 })
            .toBuffer();

          return {
            buffer: outputBuffer,
            width: metadata.width || 0,
            height: metadata.height || 0,
            orientation: metadata.orientation || 9,
          };
        },
      );

      res.setHeader("X-Image-Width", imageBuffer.width || 0);
      res.setHeader("X-Image-Height", imageBuffer.height || 0);
      res.setHeader("X-Orientation", imageBuffer.orientation);
      res.setHeader("Content-Type", "image/webp");
      res.setHeader("Content-Length", imageBuffer.buffer.length);
      res.setHeader("Cache-Control", "public, max-age=86400");
      res.send(imageBuffer.buffer);
    } catch (e) {
      console.log(e);
      res.status(404).send("Image not found");
    }
  },
  async getImageFile(req: Request, res: Response) {
    const path = req.query.path;
    const filePath = `https://192.168.10.10/unis/${path}`;

    try {
      res.setHeader(
        "Access-Control-Expose-Headers",
        "X-Image-Width, X-Image-Height, X-Orientation",
      );

      const imageBuffer = await cache.remember(
        `image:${path}`,
        24 * 60 * 60 * 1000,
        async () => {
          const response = await axios.get(filePath, {
            responseType: "arraybuffer",
            httpsAgent: agent,
          });

          const buffer = Buffer.from(response.data);

          const image = sharp(buffer);
          const metadata = await image.metadata();

          const outputBuffer = await image
            .rotate()
            .jpeg({
              quality: 85,
              mozjpeg: true,
              progressive: true,
              chromaSubsampling: "4:2:0",
            })
            .toBuffer();

          return {
            buffer: outputBuffer,
            width: metadata.width || 0,
            height: metadata.height || 0,
            orientation: metadata.orientation || 9,
          };
        },
      );
      res.setHeader("X-Image-Width", imageBuffer.width || 0);
      res.setHeader("X-Image-Height", imageBuffer.height || 0);
      res.setHeader("X-Orientation", imageBuffer.orientation);
      res.setHeader("Content-Type", "image/jpeg");
      res.setHeader("Content-Length", imageBuffer.buffer.length);
      res.setHeader("Cache-Control", "public, max-age=86400");

      res.send(imageBuffer.buffer);
    } catch (e) {
      console.log(e);
      res.status(404).send("Image not found");
    }
  },

  async getAreas(_: Request, res: Response) {
    const response = await db.select(
      "SELECT city_id, city_code, city_name FROM hd_ad_city ORDER BY city_name ASC;",
    );

    send(res).ok(response);
  },

  async getUNISLocations(req: Request, res: Response) {
    try {
      // City selected -> get areas belonging to the city
      if (req.query.city) {
        const response = await db.select(
          "SELECT area_id, code, area FROM hd_ad_area WHERE city_id = ? AND deleted = 0",
          [req.query.city],
        );

        return res.status(200).json(response);
      }

      // Division selected -> get cities belonging to the division
      if (req.query.division) {
        const response = await db.select(
          "SELECT city_id, city_code, city_name FROM hd_ad_city WHERE division_id = ? AND deleted = 0 AND city_id NOT IN (69)",
          [req.query.division],
        );

        return res.status(200).json(response);
      }

      // Nothing selected -> return divisions
      const response = await db.select(
        `SELECT division_id, division_code, division_name FROM hd_ad_division`,
      );

      return res.status(200).json(response);
    } catch (error) {
      console.error("getLocations error:", error);

      return res.status(500).json({
        message: "Failed to retrieve locations",
      });
    }
  },
  async getAllAreas(req: Request, res: Response) {
    try {
      const response = await db.select(
        "SELECT area_id, code, area FROM hd_ad_area WHERE deleted = 0",
      );

      return res.status(200).json(response);
    } catch (error) {
      console.error("getLocations error:", error);

      return res.status(500).json({
        message: "Failed to retrieve locations",
      });
    }
  },
  async getAllCities(req: Request, res: Response) {
    try {
   
      const response = await db.select(
        "SELECT city_id, city_code, city_name FROM hd_ad_city WHERE deleted = 0 AND city_id NOT IN (69)",
        [req.query.division],
      );

      return res.status(200).json(response);
    } catch (error) {
      console.error("getLocations error:", error);

      return res.status(500).json({
        message: "Failed to retrieve locations",
      });
    }
  },
  // JV MICROSITE RELATED
  async getRevenueOfJV(_: Request, res: Response) {
    const response = await db.select(
      `SELECT A.invoice_id,C.job_number, B.reference_date,
         D.address,
         CASE WHEN B.subcustomer_id = '' or B.subcustomer_id is null or B.subcustomer_id = 0 THEN 
				B.customer_name
				ELSE F.subcustomer_name END Customer_Name,
         case when C.project = '' then C.product else C.project end as Pruduct,
		 C.project project,
         A.date_from,A.date_to
          FROM hd_invoice A
          LEFT OUTER JOIN hd_contract B on A.contract_id = B.contract_id  and B.deleted = A.deleted 
          LEFT OUTER JOIN hd_contract_structure C on A.contract_structure_id = C.contract_structure_id  and A.deleted = C.deleted 
          LEFT OUTER JOIN hd_structure D on C.structure_id  = D.structure_id and D.deleted = C.deleted 
          LEFT OUTER JOIN hd_customer_subcustomer E on B.subcustomer_id = E.subcustomer_id and B.deleted = E.deleted 
          LEFT OUTER JOIN hd_customer_subcustomer F on B.customer_id = F.customer_id AND B.subcustomer_id = F.subcustomer_id and B.deleted = F.deleted
          WHERE D.category_id = 4 and D.deleted = 0 and B.deleted = 0 and A.amount = 0
          ORDER BY B.reference_date DESC`,
    );

    send(res).ok(response);
  },
  async getLocations(_: Request, res: Response) {
    const response = await db.select(
      `SELECT A.structure_id, A.structure_code, A.address AS cLocation
        FROM hd_structure A
        WHERE A.category_id = 4 AND inactive = 0
          AND A.deleted = 0
          AND EXISTS (
            SELECT 1
            FROM hd_structure_owned B
            INNER JOIN hd_structure_owner C ON B.owner_id = C.owner_id
            WHERE B.structure_id = A.structure_id
              AND B.deleted = 0
              AND C.deleted = 0
          )
        ORDER BY A.structure_id ASC`,
    );
    send(res).ok(response);
  },
  // END OF JV MICROSITE RELATED
};
